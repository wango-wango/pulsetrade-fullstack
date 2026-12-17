package com.pulsetrade.market;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.MarketsOverview;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TaifexProvider;
import com.pulsetrade.provider.TpexOpenApiProvider;
import com.pulsetrade.provider.TwelveDataProvider;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.provider.TwseOpenApiProvider;
import com.pulsetrade.provider.TwseOpenApiProvider.StockAndQuote;
import com.pulsetrade.repo.StockRepository;
import com.pulsetrade.repo.TradeRepository;
import com.pulsetrade.repo.WatchlistRepository;
import com.pulsetrade.service.StockService;
import com.pulsetrade.stream.CandleAggregator;
import com.pulsetrade.stream.RedisQuotePublisher;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Coordinates live market data synchronization when {@code pulsetrade.mode=live}:
 * <ul>
 *   <li>Startup background sync of TWSE & TPEx full stock lists, close snapshots, and market indices.</li>
 *   <li>Daily 14:15 Asia/Taipei close snapshot & stock list refresh.</li>
 *   <li>10-second Taiwan trading-hours polling of watched/priority symbols via TWSE MIS.</li>
 *   <li>5-minute index refresh & broadcast to {@code /topic/indices}.</li>
 * </ul>
 */
@Service
@ConditionalOnProperty(name = "pulsetrade.mode", havingValue = "live", matchIfMissing = true)
public class MarketSyncService {
    public static final String INDICES_REDIS_KEY = "indices:overview";
    private static final Logger log = LoggerFactory.getLogger(MarketSyncService.class);

    private static final List<String> PRIORITY_TW_SYMBOLS = List.of(
            "2330.TW", "0050.TW", "2317.TW", "2454.TW", "2308.TW", "2881.TW", "6488.TWO", "0056.TW"
    );

    private record IndexDef(String symbol, String name, String region) {}

    private static final List<IndexDef> TW_INDICES = List.of(
            new IndexDef("^TWII", "加權指數", "tw"),
            new IndexDef("^TWOII", "櫃買指數", "tw"),
            new IndexDef("TXF-N", "台指電子盤", "tw"),
            new IndexDef("^TWELEC", "電子指數", "tw"),
            new IndexDef("^TWFIN", "金融保險", "tw"),
            new IndexDef("TXF", "台指期貨", "tw"),
            new IndexDef("SGX-TWN", "新加坡富台期指", "tw"),
            new IndexDef("SGX-TWN-N", "新加坡富台期指電子盤", "tw")
    );
    private static final List<IndexDef> US_INDICES = List.of(
            new IndexDef("SPX", "S&P 500", "us"),
            new IndexDef("IXIC", "NASDAQ 綜合", "us"),
            new IndexDef("DJI", "道瓊工業", "us"),
            new IndexDef("SOX", "費城半導體", "us")
    );
    private static final List<IndexDef> INTL_INDICES = List.of(
            new IndexDef("N225", "日經 225", "intl"),
            new IndexDef("HSI", "香港恆生", "intl"),
            new IndexDef("KS11", "韓國 KOSPI", "intl"),
            new IndexDef("GDAXI", "德國 DAX", "intl")
    );

    private final TwseOpenApiProvider twseProvider;
    private final TpexOpenApiProvider tpexProvider;
    private final TwseMisProvider misProvider;
    private final TwelveDataProvider twelveData;
    private final TaifexProvider taifexProvider;
    private final StockRepository stockRepo;
    private final StockService stockService;
    private final WatchlistRepository watchlistRepo;
    private final TradeRepository tradeRepo;
    private final RedisQuotePublisher publisher;
    private final CandleAggregator aggregator;
    private final MarketClock clock;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final SimpMessagingTemplate stomp;

    private final Map<String, Long> lastVolumes = new ConcurrentHashMap<>();
    private volatile MarketsOverview cachedOverview;

    @Autowired
    public MarketSyncService(TwseOpenApiProvider twseProvider,
                             TpexOpenApiProvider tpexProvider,
                             TwseMisProvider misProvider,
                             TwelveDataProvider twelveData,
                             ObjectProvider<TaifexProvider> taifexProvider,
                             StockRepository stockRepo,
                             StockService stockService,
                             WatchlistRepository watchlistRepo,
                             ObjectProvider<TradeRepository> tradeRepoProvider,
                             RedisQuotePublisher publisher,
                             CandleAggregator aggregator,
                             MarketClock clock,
                             StringRedisTemplate redis,
                             ObjectMapper mapper,
                             SimpMessagingTemplate stomp) {
        this(twseProvider, tpexProvider, misProvider, twelveData,
                taifexProvider != null ? taifexProvider.getIfAvailable() : null,
                stockRepo, stockService, watchlistRepo,
                tradeRepoProvider != null ? tradeRepoProvider.getIfAvailable() : null,
                publisher, aggregator, clock, redis, mapper, stomp);
    }

    public MarketSyncService(TwseOpenApiProvider twseProvider,
                             TpexOpenApiProvider tpexProvider,
                             TwseMisProvider misProvider,
                             TwelveDataProvider twelveData,
                             StockRepository stockRepo,
                             StockService stockService,
                             WatchlistRepository watchlistRepo,
                             RedisQuotePublisher publisher,
                             CandleAggregator aggregator,
                             MarketClock clock,
                             StringRedisTemplate redis,
                             ObjectMapper mapper,
                             SimpMessagingTemplate stomp) {
        this(twseProvider, tpexProvider, misProvider, twelveData, (TaifexProvider) null,
                stockRepo, stockService, watchlistRepo, (TradeRepository) null,
                publisher, aggregator, clock, redis, mapper, stomp);
    }

    private MarketSyncService(TwseOpenApiProvider twseProvider,
                              TpexOpenApiProvider tpexProvider,
                              TwseMisProvider misProvider,
                              TwelveDataProvider twelveData,
                              TaifexProvider taifexProvider,
                              StockRepository stockRepo,
                              StockService stockService,
                              WatchlistRepository watchlistRepo,
                              TradeRepository tradeRepo,
                              RedisQuotePublisher publisher,
                              CandleAggregator aggregator,
                              MarketClock clock,
                              StringRedisTemplate redis,
                              ObjectMapper mapper,
                              SimpMessagingTemplate stomp) {
        this.twseProvider = twseProvider;
        this.tpexProvider = tpexProvider;
        this.misProvider = misProvider;
        this.twelveData = twelveData;
        this.taifexProvider = taifexProvider;
        this.stockRepo = stockRepo;
        this.stockService = stockService;
        this.watchlistRepo = watchlistRepo;
        this.tradeRepo = tradeRepo;
        this.publisher = publisher;
        this.aggregator = aggregator;
        this.clock = clock;
        this.redis = redis;
        this.mapper = mapper;
        this.stomp = stomp;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        CompletableFuture.runAsync(() -> {
            try {
                log.info("Starting background live market sync...");
                syncTaiwanCloseSnapshots();
                refreshLatestTwQuotes(List.of());
                refreshIndices();
                log.info("Initial live market sync finished.");
            } catch (Exception e) {
                log.warn("Background live market sync encountered an error: {}", e.toString());
            }
        });
    }

    @Scheduled(cron = "0 15 14 * * MON-FRI", zone = "Asia/Taipei")
    public void scheduledCloseSync() {
        syncTaiwanCloseSnapshots();
        refreshLatestTwQuotes(List.of());
    }

    public void syncTaiwanCloseSnapshots() {
        List<StockAndQuote> all = new ArrayList<>();
        List<StockAndQuote> twse = twseProvider.fetchAllStocksAndClose();
        List<StockAndQuote> tpex = tpexProvider.fetchAllStocksAndClose();
        all.addAll(twse);
        all.addAll(tpex);

        if (all.isEmpty()) {
            log.warn("TWSE/TPEx sync returned 0 rows; keeping existing stock list.");
            return;
        }
        List<Stock> stocks = all.stream().map(StockAndQuote::stock).toList();
        stockRepo.upsertBatch(stocks);
        stockService.refreshCache();

        Duration ttl = Duration.ofHours(24);
        for (StockAndQuote sq : all) {
            publisher.storeSnapshot(sq.quote(), ttl);
        }
        log.info("Synced {} TWSE + {} TPEx stocks and close snapshots.", twse.size(), tpex.size());
    }

    @Scheduled(fixedDelay = 10_000, initialDelay = 15_000)
    public void pollTaiwanRealtime() {
        if (!clock.isTwTradingHours() || misProvider.isCircuitOpen()) {
            return;
        }
        refreshLatestTwQuotes(List.of());
    }

    /**
     * Fetches the freshest intraday or same-day closing prices directly from TWSE MIS for all
     * portfolio holdings, watched symbols, priority Taiwan stocks, and any requested extra symbols.
     * Ensures portfolio &amp; watchlist quotes reflect today's actual prices even before TWSE
     * STOCK_DAY_ALL publishes in the late afternoon.
     */
    public int refreshLatestTwQuotes(Collection<String> extraSymbols) {
        if (misProvider == null || misProvider.isCircuitOpen()) {
            return 0;
        }
        Set<String> symbols = new LinkedHashSet<>();
        if (extraSymbols != null) {
            symbols.addAll(extraSymbols);
        }
        if (tradeRepo != null) {
            try {
                symbols.addAll(tradeRepo.findDistinctSymbols());
            } catch (RuntimeException e) {
                log.debug("Could not read portfolio trade symbols: {}", e.toString());
            }
        }
        if (watchlistRepo != null) {
            try {
                symbols.addAll(watchlistRepo.findAllWatchedSymbols());
            } catch (RuntimeException e) {
                log.debug("Could not read watched symbols: {}", e.toString());
            }
        }
        symbols.addAll(PRIORITY_TW_SYMBOLS);

        List<Stock> targets = new ArrayList<>();
        for (String sym : symbols) {
            stockService.find(sym).ifPresent(s -> {
                if ("TWSE".equalsIgnoreCase(s.market()) || "TPEX".equalsIgnoreCase(s.market())) {
                    targets.add(s);
                }
            });
            if (targets.size() >= 50) {
                break;
            }
        }
        if (targets.isEmpty()) {
            return 0;
        }

        boolean tradingHours = clock != null && clock.isTwTradingHours();
        var result = misProvider.fetchBatch(targets);
        int updated = 0;
        for (Quote q : result.quotes().values()) {
            Long prevVol = lastVolumes.put(q.symbol(), q.volume());
            long delta = prevVol == null ? 0L : Math.max(0L, q.volume() - prevVol);
            if (tradingHours) {
                aggregator.apply(q.symbol(), q.timestamp(), q.price(), delta);
                publisher.publish(q);
            } else {
                // After hours, MIS carries today's official 13:30 closing price; store as fresh CLOSE snapshot
                Quote normalized = new Quote(
                        q.symbol(), q.seq(), q.timestamp(), q.price(), q.bid(), q.ask(), q.spread(),
                        q.bidSize(), q.askSize(), q.open(), q.high(), q.low(), q.prevClose(),
                        q.change(), q.changePercent(), q.volume(), q.marketCap(), q.currency(),
                        "REF".equals(q.source()) ? "REF" : "CLOSE", false);
                publisher.storeSnapshot(normalized, Duration.ofHours(24));
            }
            updated++;
        }
        if (updated > 0 && !tradingHours) {
            log.info("Refreshed {} Taiwan portfolio/watchlist quotes from TWSE MIS.", updated);
        }
        return updated;
    }

    @Scheduled(fixedDelay = 300_000, initialDelay = 60_000)
    public void refreshIndices() {
        Map<String, MarketIndex> twMap = new LinkedHashMap<>();
        for (MarketIndex idx : twseProvider.fetchIndices()) {
            twMap.put(idx.symbol(), idx);
        }
        tpexProvider.fetchIndex().ifPresent(idx -> twMap.put(idx.symbol(), idx));
        if (taifexProvider != null) {
            taifexProvider.fetchTxfDay().ifPresent(idx -> twMap.put(idx.symbol(), idx));
            taifexProvider.fetchTxfAfterHours().ifPresent(idx -> twMap.put(idx.symbol(), idx));
        }

        List<MarketIndex> tw = fillMissing(TW_INDICES, twMap);

        Map<String, MarketIndex> usMap = new LinkedHashMap<>();
        for (IndexDef def : US_INDICES) {
            twelveData.fetchIndex(def.symbol(), def.name(), def.region())
                    .ifPresent(idx -> usMap.put(idx.symbol(), idx));
        }
        List<MarketIndex> us = fillMissing(US_INDICES, usMap);

        Map<String, MarketIndex> intlMap = new LinkedHashMap<>();
        for (IndexDef def : INTL_INDICES) {
            twelveData.fetchIndex(def.symbol(), def.name(), def.region())
                    .ifPresent(idx -> intlMap.put(idx.symbol(), idx));
        }
        List<MarketIndex> intl = fillMissing(INTL_INDICES, intlMap);

        MarketsOverview overview = new MarketsOverview(Instant.now(), tw, us, intl);
        cachedOverview = overview;
        try {
            if (redis != null) {
                redis.opsForValue().set(INDICES_REDIS_KEY, mapper.writeValueAsString(overview), Duration.ofHours(24));
            }
        } catch (Exception e) {
            log.debug("Could not cache indices overview in Redis: {}", e.toString());
        }
        try {
            if (stomp != null) {
                stomp.convertAndSend("/topic/indices", overview);
            }
        } catch (Exception e) {
            log.debug("Could not broadcast indices over STOMP: {}", e.toString());
        }
    }

    public MarketsOverview getOverview() {
        MarketsOverview ov = cachedOverview;
        if (ov != null) {
            return ov;
        }
        if (redis != null) {
            try {
                String json = redis.opsForValue().get(INDICES_REDIS_KEY);
                if (json != null) {
                    ov = mapper.readValue(json, MarketsOverview.class);
                    cachedOverview = ov;
                    return ov;
                }
            } catch (Exception ignored) {
            }
        }
        return new MarketsOverview(Instant.now(),
                fillMissing(TW_INDICES, Map.of()),
                fillMissing(US_INDICES, Map.of()),
                fillMissing(INTL_INDICES, Map.of()));
    }

    private List<MarketIndex> fillMissing(List<IndexDef> defs, Map<String, MarketIndex> fetched) {
        List<MarketIndex> out = new ArrayList<>(defs.size());
        Instant now = Instant.now();
        for (IndexDef def : defs) {
            MarketIndex hit = fetched.get(def.symbol());
            if (hit != null) {
                out.add(hit);
                continue;
            }
            Optional<Stock> seeded = stockService.find(def.symbol());
            double bp = seeded.map(s -> s.basePrice() != null ? s.basePrice().doubleValue() : 0.0).orElse(0.0);
            out.add(new MarketIndex(def.symbol(), def.name(), def.region(), bp, 0.0, 0.0,
                    bp, bp, bp, bp, 0L, now, "DB", true));
        }
        return out;
    }
}
