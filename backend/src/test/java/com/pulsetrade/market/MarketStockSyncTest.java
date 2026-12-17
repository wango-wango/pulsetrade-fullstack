package com.pulsetrade.market;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TpexOpenApiProvider;
import com.pulsetrade.provider.TwelveDataProvider;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.provider.TwseOpenApiProvider;
import com.pulsetrade.provider.TwseOpenApiProvider.StockAndQuote;
import com.pulsetrade.repo.StockRepository;
import com.pulsetrade.repo.WatchlistRepository;
import com.pulsetrade.service.StockService;
import com.pulsetrade.stream.CandleAggregator;
import com.pulsetrade.stream.RedisQuotePublisher;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.messaging.simp.SimpMessagingTemplate;

class MarketStockSyncTest {

    @Test
    void syncTaiwanCloseSnapshotsIsIdempotentOnRerunAndPreservesMarketValues() {
        TwseOpenApiProvider twseProvider = mock(TwseOpenApiProvider.class);
        TpexOpenApiProvider tpexProvider = mock(TpexOpenApiProvider.class);
        TwseMisProvider misProvider = mock(TwseMisProvider.class);
        TwelveDataProvider twelveData = mock(TwelveDataProvider.class);
        StockRepository stockRepo = mock(StockRepository.class);
        StockService stockService = mock(StockService.class);
        WatchlistRepository watchlistRepo = mock(WatchlistRepository.class);
        RedisQuotePublisher publisher = mock(RedisQuotePublisher.class);
        CandleAggregator aggregator = mock(CandleAggregator.class);
        MarketClock clock = mock(MarketClock.class);
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        SimpMessagingTemplate stomp = mock(SimpMessagingTemplate.class);

        Map<String, Stock> dbTable = new LinkedHashMap<>();
        doAnswer(inv -> {
            List<Stock> batch = inv.getArgument(0);
            for (Stock s : batch) {
                dbTable.put(s.symbol(), s); // simulates ON CONFLICT (symbol) DO UPDATE
            }
            return null;
        }).when(stockRepo).upsertBatch(anyList());

        Instant t1 = Instant.parse("2026-12-15T05:30:00Z");
        StockAndQuote twseRun1 = sq("2330.TW", "台積電", "STOCK", "TWSE", 2010.0, t1);
        StockAndQuote tpexRun1 = sq("6488.TWO", "環球晶", "STOCK", "TPEX", 415.0, t1);
        StockAndQuote twseRun2 = sq("2330.TW", "台積電", "STOCK", "TWSE", 2035.0, t1);
        StockAndQuote tpexRun2 = sq("6488.TWO", "環球晶", "STOCK", "TPEX", 420.0, t1);

        when(twseProvider.fetchAllStocksAndClose()).thenReturn(List.of(twseRun1), List.of(twseRun2));
        when(tpexProvider.fetchAllStocksAndClose()).thenReturn(List.of(tpexRun1), List.of(tpexRun2));

        MarketSyncService sync = new MarketSyncService(
                twseProvider, tpexProvider, misProvider, twelveData,
                stockRepo, stockService, watchlistRepo, publisher,
                aggregator, clock, redis, new ObjectMapper(), stomp);

        // First run
        sync.syncTaiwanCloseSnapshots();
        assertThat(dbTable).hasSize(2);
        assertThat(dbTable.get("2330.TW").market()).isEqualTo("TWSE");
        assertThat(dbTable.get("6488.TWO").market()).isEqualTo("TPEX");
        assertThat(dbTable.get("2330.TW").basePrice()).isEqualByComparingTo("2010.0");

        // Second run (idempotent: no duplicate rows, price updated)
        sync.syncTaiwanCloseSnapshots();
        assertThat(dbTable).hasSize(2);
        assertThat(dbTable.get("2330.TW").basePrice()).isEqualByComparingTo("2035.0");
        assertThat(dbTable.get("6488.TWO").basePrice()).isEqualByComparingTo("420.0");
        verify(stockRepo, times(2)).upsertBatch(anyList());
        verify(stockService, times(2)).refreshCache();
    }

    @Test
    void stockRepositoryUpsertBatchUsesOnConflictDoUpdateForIdempotency() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        StockRepository repo = new StockRepository(jdbc);
        Stock s = new Stock("2330.TW", "台積電", "STOCK", "TWSE", "TWD", 0L, 2, BigDecimal.valueOf(2010.0), "TWSE");

        repo.upsertBatch(List.of(s));

        ArgumentCaptor<String> sqlCaptor = ArgumentCaptor.forClass(String.class);
        verify(jdbc).batchUpdate(sqlCaptor.capture(), anyList(), anyInt(), any());
        assertThat(sqlCaptor.getValue())
                .contains("INSERT INTO stocks")
                .contains("ON CONFLICT (symbol) DO UPDATE SET")
                .contains("market = EXCLUDED.market");
    }

    private static StockAndQuote sq(String sym, String name, String type, String market, double price, Instant ts) {
        Stock stock = new Stock(sym, name, type, market, "TWD", 0L, 2, BigDecimal.valueOf(price), market);
        Quote quote = new Quote(sym, 0L, ts, price, price, price, 0.0, 0, 0,
                price, price, price, price, 0.0, 0.0, 1000L, 0L, "TWD", "CLOSE", false);
        return new StockAndQuote(stock, quote);
    }
}
