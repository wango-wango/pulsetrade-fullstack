package com.pulsetrade.service;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.CandleResponse;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.FinMindClient;
import com.pulsetrade.provider.TwelveDataProvider;
import com.pulsetrade.repo.CandleRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class CandleService {
    private static final Logger log = LoggerFactory.getLogger(CandleService.class);
    private static final Duration BACKFILL_TTL = Duration.ofHours(24);

    private final StockService stocks;
    private final CandleRepository repo;
    private final FinMindClient finMind;
    private final TwelveDataProvider twelveData;
    private final boolean liveMode;
    private final Map<String, Instant> lastBackfill = new ConcurrentHashMap<>();

    public CandleService(StockService stocks,
                         CandleRepository repo,
                         FinMindClient finMind,
                         TwelveDataProvider twelveData,
                         @Value("${pulsetrade.mode:live}") String mode) {
        this.stocks = stocks;
        this.repo = repo;
        this.finMind = finMind;
        this.twelveData = twelveData;
        this.liveMode = !"simulator".equalsIgnoreCase(mode);
    }

    public CandleResponse candles(String symbol, Interval iv, int limit, Instant to) {
        Stock stock = stocks.get(symbol);
        if (liveMode && iv == Interval.D1) {
            lazyBackfillDailyIfNeeded(stock);
        }
        Instant upper = to != null ? to : Instant.now().plusSeconds(iv.seconds());
        List<Candle> rows = repo.findBefore(stock.symbol(), iv, upper, limit).stream()
                .map(c -> new Candle(c.time(), c.timestamp(), r(c.open(), stock), r(c.high(), stock),
                        r(c.low(), stock), r(c.close(), stock), c.volume()))
                .toList();
        return new CandleResponse(stock.symbol(), iv.code(), rows.size(), rows);
    }

    private void lazyBackfillDailyIfNeeded(Stock stock) {
        Instant now = Instant.now();
        Instant last = lastBackfill.get(stock.symbol());
        long existingCount = repo.count(stock.symbol(), Interval.D1);
        if (existingCount >= 5 && last != null && last.plus(BACKFILL_TTL).isAfter(now)) {
            return;
        }
        lastBackfill.put(stock.symbol(), now);
        try {
            List<Candle> fetched;
            if ("TWSE".equalsIgnoreCase(stock.market()) || "TPEX".equalsIgnoreCase(stock.market())) {
                fetched = finMind.fetchDailyCandles(stock.symbol(), LocalDate.now().minusYears(2));
            } else {
                fetched = twelveData.fetchDailyCandles(stock.symbol(), 250);
            }
            if (!fetched.isEmpty()) {
                repo.insertBatchIgnoreConflicts(stock.symbol(), Interval.D1, fetched);
                log.info("Backfilled {} daily candles for {}", fetched.size(), stock.symbol());
            }
        } catch (RuntimeException e) {
            log.warn("Lazy backfill failed for {}: {}", stock.symbol(), e.toString());
        }
    }

    private static double r(double v, Stock s) {
        return BigDecimal.valueOf(v).setScale(s.priceScale(), RoundingMode.HALF_UP).doubleValue();
    }
}
