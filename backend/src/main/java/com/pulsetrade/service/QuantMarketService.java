package com.pulsetrade.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.market.MarketSyncService;
import com.pulsetrade.model.Models.HeavyweightItem;
import com.pulsetrade.model.Models.HeavyweightsResponse;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.MarketsOverview;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.SectorFlowItem;
import com.pulsetrade.model.Models.SectorFlowStock;
import com.pulsetrade.model.Models.SectorFlowsResponse;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.stream.MarketDataRouter;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * Fast aggregated market analytics for Taiwan heavyweights (Treemap / index contribution)
 * and 10-sector capital flow rotation, backed by batch Redis {@code multiGet}.
 */
@Service
public class QuantMarketService {
    private static final Logger log = LoggerFactory.getLogger(QuantMarketService.class);
    private static final ZoneId TAIPEI_ZONE = ZoneId.of("Asia/Taipei");
    private static final double DEFAULT_TAIEX_PRICE = 22000.0;
    private static final int MAX_SECTOR_TOP_STOCKS = 5;

    static final String SECTOR_FOUNDRY = "晶圓代工 / 先進封裝";
    static final String SECTOR_IC_DESIGN = "IC設計 / 手機AI";
    static final String SECTOR_AI_SERVER = "AI伺服器 / 代工";
    static final String SECTOR_PCB = "PCB / IC載板";
    static final String SECTOR_THERMAL_POWER = "散熱 / 電源模組";
    static final String SECTOR_MEMORY_PASSIVE = "記憶體 / 被動元件";
    static final String SECTOR_HEAVY_ELECTRIC = "重電設備 / 機電";
    static final String SECTOR_FINANCE = "金融保險金控";
    static final String SECTOR_SHIPPING = "貨櫃航運";
    static final String SECTOR_TRADITIONAL = "塑化傳產";

    record HeavyweightDef(String symbol, String defaultName, String sector, double weightPercent) {}

    private static final Map<String, String> SECTOR_CATEGORIES = new LinkedHashMap<>();

    static {
        SECTOR_CATEGORIES.put(SECTOR_FOUNDRY, "電子");
        SECTOR_CATEGORIES.put(SECTOR_IC_DESIGN, "電子");
        SECTOR_CATEGORIES.put(SECTOR_AI_SERVER, "電子");
        SECTOR_CATEGORIES.put(SECTOR_PCB, "電子");
        SECTOR_CATEGORIES.put(SECTOR_THERMAL_POWER, "電子");
        SECTOR_CATEGORIES.put(SECTOR_MEMORY_PASSIVE, "電子");
        SECTOR_CATEGORIES.put(SECTOR_HEAVY_ELECTRIC, "傳產");
        SECTOR_CATEGORIES.put(SECTOR_FINANCE, "金融");
        SECTOR_CATEGORIES.put(SECTOR_SHIPPING, "傳產");
        SECTOR_CATEGORIES.put(SECTOR_TRADITIONAL, "傳產");
    }

    static final List<HeavyweightDef> HEAVYWEIGHTS = List.of(
            new HeavyweightDef("2330.TW", "台積電", SECTOR_FOUNDRY, 36.5),
            new HeavyweightDef("2454.TW", "聯發科", SECTOR_IC_DESIGN, 4.2),
            new HeavyweightDef("2317.TW", "鴻海", SECTOR_AI_SERVER, 4.1),
            new HeavyweightDef("2308.TW", "台達電", SECTOR_THERMAL_POWER, 2.8),
            new HeavyweightDef("2382.TW", "廣達", SECTOR_AI_SERVER, 2.4),
            new HeavyweightDef("2881.TW", "富邦金", SECTOR_FINANCE, 2.0),
            new HeavyweightDef("2882.TW", "國泰金", SECTOR_FINANCE, 1.7),
            new HeavyweightDef("3711.TW", "日月光投控", SECTOR_FOUNDRY, 1.5),
            new HeavyweightDef("2891.TW", "中信金", SECTOR_FINANCE, 1.4),
            new HeavyweightDef("2412.TW", "中華電", SECTOR_TRADITIONAL, 1.3),
            new HeavyweightDef("2303.TW", "聯電", SECTOR_FOUNDRY, 1.2),
            new HeavyweightDef("2345.TW", "智邦", SECTOR_AI_SERVER, 1.1),
            new HeavyweightDef("6669.TW", "緯穎", SECTOR_AI_SERVER, 1.0),
            new HeavyweightDef("3008.TW", "大立光", SECTOR_IC_DESIGN, 0.9),
            new HeavyweightDef("3037.TW", "欣興", SECTOR_PCB, 0.8),
            new HeavyweightDef("2059.TW", "川湖", SECTOR_AI_SERVER, 0.7),
            new HeavyweightDef("2383.TW", "台光電", SECTOR_PCB, 0.7),
            new HeavyweightDef("3443.TW", "創意", SECTOR_IC_DESIGN, 0.6),
            new HeavyweightDef("2327.TW", "國巨", SECTOR_MEMORY_PASSIVE, 0.6),
            new HeavyweightDef("2344.TW", "華邦電", SECTOR_MEMORY_PASSIVE, 0.6),
            new HeavyweightDef("2886.TW", "兆豐金", SECTOR_FINANCE, 0.9),
            new HeavyweightDef("2885.TW", "元大金", SECTOR_FINANCE, 0.8),
            new HeavyweightDef("2892.TW", "第一金", SECTOR_FINANCE, 0.7),
            new HeavyweightDef("2887.TW", "台新金", SECTOR_FINANCE, 0.7),
            new HeavyweightDef("2890.TW", "永豐金", SECTOR_FINANCE, 0.6),
            new HeavyweightDef("1303.TW", "南亞", SECTOR_TRADITIONAL, 0.7),
            new HeavyweightDef("6505.TW", "台塑化", SECTOR_TRADITIONAL, 0.7),
            new HeavyweightDef("2368.TW", "金像電", SECTOR_PCB, 0.6),
            new HeavyweightDef("1519.TW", "華城", SECTOR_HEAVY_ELECTRIC, 0.6),
            new HeavyweightDef("2603.TW", "長榮", SECTOR_SHIPPING, 0.9)
    );

    private final Optional<MarketSyncService> marketSync;
    private final StockService stockService;
    private final QuoteService quoteService;
    private final MarketDataRouter router;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;

    public QuantMarketService(Optional<MarketSyncService> marketSync,
                              StockService stockService,
                              QuoteService quoteService,
                              MarketDataRouter router,
                              StringRedisTemplate redis,
                              ObjectMapper mapper) {
        this.marketSync = marketSync;
        this.stockService = stockService;
        this.quoteService = quoteService;
        this.router = router;
        this.redis = redis;
        this.mapper = mapper;
    }

    public HeavyweightsResponse heavyweights(boolean isAdmin) {
        MarketIndex taiex = resolveTaiexIndex();
        double indexPrice = (taiex != null && taiex.price() > 0.0) ? taiex.price() : DEFAULT_TAIEX_PRICE;
        double indexChange = taiex != null ? taiex.change() : 0.0;
        double indexChangePercent = taiex != null ? taiex.changePercent() : 0.0;

        Map<String, Quote> quotes = batchResolveQuotes(isAdmin);

        List<HeavyweightItem> items = new ArrayList<>(HEAVYWEIGHTS.size());
        double totalContribution = 0.0;
        int upCount = 0;
        int downCount = 0;
        int flatCount = 0;

        for (HeavyweightDef def : HEAVYWEIGHTS) {
            Quote q = quotes.get(def.symbol());
            String name = resolveName(def);
            double price = q != null ? q.price() : 0.0;
            double change = q != null ? q.change() : 0.0;
            double changePct = q != null ? q.changePercent() : 0.0;
            long volume = q != null ? q.volume() : 0L;
            String source = q != null && q.source() != null ? q.source() : "NONE";

            double turnoverBillion = round2((price * volume) / 1e8);
            double contributionPoints = computeContributionPoints(indexPrice, def.weightPercent(), changePct);
            totalContribution += contributionPoints;

            if (changePct > 0.0 || (changePct == 0.0 && change > 0.0)) {
                upCount++;
            } else if (changePct < 0.0 || (changePct == 0.0 && change < 0.0)) {
                downCount++;
            } else {
                flatCount++;
            }

            items.add(new HeavyweightItem(
                    def.symbol(),
                    name,
                    def.sector(),
                    def.weightPercent(),
                    round2(price),
                    round2(change),
                    round2(changePct),
                    volume,
                    turnoverBillion,
                    contributionPoints,
                    source
            ));
        }

        items.sort(Comparator
                .comparingDouble((HeavyweightItem item) -> Math.abs(item.contributionPoints()))
                .reversed()
                .thenComparing(Comparator.comparingDouble(HeavyweightItem::weightPercent).reversed()));

        return new HeavyweightsResponse(
                Instant.now(),
                round2(indexPrice),
                round2(indexChange),
                round2(indexChangePercent),
                round2(totalContribution),
                upCount,
                downCount,
                flatCount,
                List.copyOf(items)
        );
    }

    public SectorFlowsResponse sectorFlows(boolean isAdmin) {
        Map<String, Quote> quotes = batchResolveQuotes(isAdmin);

        Map<String, List<HeavyweightDef>> bySector = new LinkedHashMap<>();
        for (String sector : SECTOR_CATEGORIES.keySet()) {
            bySector.put(sector, new ArrayList<>());
        }
        for (HeavyweightDef def : HEAVYWEIGHTS) {
            bySector.computeIfAbsent(def.sector(), k -> new ArrayList<>()).add(def);
        }

        List<SectorFlowItem> sectors = new ArrayList<>(bySector.size());
        for (Map.Entry<String, List<HeavyweightDef>> entry : bySector.entrySet()) {
            String sector = entry.getKey();
            List<HeavyweightDef> defs = entry.getValue();
            if (defs.isEmpty()) {
                continue;
            }

            double netFlowRaw = 0.0;
            double changeSum = 0.0;
            int upCount = 0;
            int downCount = 0;
            List<SectorFlowStock> stocks = new ArrayList<>(defs.size());

            for (HeavyweightDef def : defs) {
                Quote q = quotes.get(def.symbol());
                String name = resolveName(def);
                double price = q != null ? q.price() : 0.0;
                double change = q != null ? q.change() : 0.0;
                double changePct = q != null ? q.changePercent() : 0.0;
                long volume = q != null ? q.volume() : 0L;

                double signedFlow = computeSignedFlowBillion(price, volume, changePct);
                netFlowRaw += signedFlow;
                changeSum += changePct;

                if (changePct > 0.0 || (changePct == 0.0 && change > 0.0)) {
                    upCount++;
                } else if (changePct < 0.0 || (changePct == 0.0 && change < 0.0)) {
                    downCount++;
                }

                stocks.add(new SectorFlowStock(
                        def.symbol(),
                        name,
                        round2(price),
                        round2(changePct),
                        round2(signedFlow)
                ));
            }

            stocks.sort(Comparator
                    .comparingDouble((SectorFlowStock s) -> Math.abs(s.flowBillion()))
                    .reversed());
            List<SectorFlowStock> topStocks = stocks.size() <= MAX_SECTOR_TOP_STOCKS
                    ? List.copyOf(stocks)
                    : List.copyOf(stocks.subList(0, MAX_SECTOR_TOP_STOCKS));

            double netFlowBillion = round2(netFlowRaw);
            double avgChangePercent = round2(changeSum / defs.size());
            double momentumBillion = computeMomentumBillion(netFlowBillion, avgChangePercent, upCount, downCount);
            String quadrant = classifyQuadrant(netFlowBillion, momentumBillion);
            String category = SECTOR_CATEGORIES.getOrDefault(sector, "電子");

            sectors.add(new SectorFlowItem(
                    sector,
                    category,
                    netFlowBillion,
                    momentumBillion,
                    avgChangePercent,
                    upCount,
                    downCount,
                    quadrant,
                    topStocks
            ));
        }

        sectors.sort(Comparator
                .comparingDouble((SectorFlowItem s) -> Math.abs(s.netFlowBillion()))
                .reversed());

        String tradeDate = LocalDate.now(TAIPEI_ZONE).toString();
        return new SectorFlowsResponse(Instant.now(), tradeDate, List.copyOf(sectors));
    }

    static double computeContributionPoints(double taiexPrice, double weightPercent, double changePercent) {
        return round2(taiexPrice * (weightPercent / 100.0) * (changePercent / 100.0));
    }

    static double computeSignedFlowBillion(double price, long volume, double changePercent) {
        if (price <= 0.0 || volume <= 0L || changePercent == 0.0) {
            return 0.0;
        }
        double turnoverBillion = (price * volume) / 1e8;
        double conviction = Math.min(1.0, Math.abs(changePercent) / 3.0);
        return turnoverBillion * Math.signum(changePercent) * conviction;
    }

    static double computeMomentumBillion(double netFlowBillion, double avgChangePercent, int upCount, int downCount) {
        double raw = Math.abs(netFlowBillion) * (avgChangePercent >= 0.0 ? 0.45 : -0.45) + (upCount - downCount) * 1.5;
        return round2(raw);
    }

    static String classifyQuadrant(double netFlowBillion, double momentumBillion) {
        if (netFlowBillion >= 0.0) {
            return momentumBillion >= 0.0 ? "SURGE" : "ROTATE";
        }
        return momentumBillion >= 0.0 ? "WATCH" : "EBB";
    }

    static double round2(double value) {
        if (!Double.isFinite(value)) {
            return 0.0;
        }
        double r = Math.round(value * 100.0) / 100.0;
        return r == 0.0 ? 0.0 : r; // avoid -0.0
    }

    private MarketIndex resolveTaiexIndex() {
        if (marketSync == null || marketSync.isEmpty()) {
            return null;
        }
        try {
            MarketsOverview overview = marketSync.get().getOverview();
            if (overview == null || overview.tw() == null) {
                return null;
            }
            for (MarketIndex idx : overview.tw()) {
                if ("^TWII".equals(idx.symbol())) {
                    return idx;
                }
            }
        } catch (RuntimeException e) {
            log.debug("Failed to read TAIEX from MarketSyncService: {}", e.toString());
        }
        return null;
    }

    private Map<String, Quote> batchResolveQuotes(boolean isAdmin) {
        Map<String, Quote> resolved = new HashMap<>(HEAVYWEIGHTS.size() * 2);
        List<String> allSymbols = HEAVYWEIGHTS.stream().map(HeavyweightDef::symbol).toList();

        boolean useVip = isAdmin && router != null && router.isFubonAlive();
        if (useVip) {
            readMultiGet(allSymbols, MarketDataRouter.VIP_KEY_PREFIX, resolved);
        }

        List<String> missingAfterVip = allSymbols.stream()
                .filter(sym -> !resolved.containsKey(sym))
                .toList();
        if (!missingAfterVip.isEmpty()) {
            readMultiGet(missingAfterVip, QuoteService.KEY_PREFIX, resolved);
        }

        // Fast in-memory fallback for any symbols still missing from Redis
        Instant now = Instant.now();
        for (String sym : allSymbols) {
            if (resolved.containsKey(sym)) {
                continue;
            }
            Quote fallback = resolveFallbackQuote(sym, now);
            if (fallback != null) {
                resolved.put(sym, fallback);
            }
        }
        return resolved;
    }

    private void readMultiGet(List<String> symbols, String prefix, Map<String, Quote> target) {
        if (redis == null || symbols.isEmpty()) {
            return;
        }
        List<String> keys = new ArrayList<>(symbols.size());
        for (String sym : symbols) {
            keys.add(prefix + sym);
        }
        try {
            List<String> values = redis.opsForValue().multiGet(keys);
            if (values == null) {
                return;
            }
            int count = Math.min(symbols.size(), values.size());
            for (int i = 0; i < count; i++) {
                String json = values.get(i);
                if (json == null || json.isBlank()) {
                    continue;
                }
                try {
                    Quote q = mapper.readValue(json, Quote.class);
                    if (q != null) {
                        target.put(symbols.get(i), q);
                    }
                } catch (Exception e) {
                    log.debug("Failed to parse cached quote for {}: {}", symbols.get(i), e.toString());
                }
            }
        } catch (DataAccessException e) {
            log.warn("Redis multiGet failed for prefix {}: {}", prefix, e.toString());
        }
    }

    private Quote resolveFallbackQuote(String symbol, Instant now) {
        if (stockService != null) {
            Optional<Stock> stock = stockService.find(symbol);
            if (stock.isPresent() && stock.get().basePrice() != null && stock.get().basePrice().doubleValue() > 0.0) {
                double bp = stock.get().basePrice().doubleValue();
                return new Quote(symbol, 0L, now, bp, bp, bp, 0.0, 0, 0,
                        bp, bp, bp, bp, 0.0, 0.0, 0L, 0L, stock.get().currency(), "DB", true);
            }
        }
        if (quoteService != null) {
            try {
                return quoteService.get(symbol);
            } catch (RuntimeException e) {
                log.debug("QuoteService fallback failed for {}: {}", symbol, e.toString());
            }
        }
        return null;
    }

    private String resolveName(HeavyweightDef def) {
        if (stockService != null) {
            Optional<Stock> s = stockService.find(def.symbol());
            if (s.isPresent() && s.get().name() != null && !s.get().name().isBlank()) {
                return s.get().name();
            }
        }
        return def.defaultName();
    }
}
