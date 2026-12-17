package com.pulsetrade.service;

import com.pulsetrade.model.Models.CreateTradeRequest;
import com.pulsetrade.model.Models.DividendEvent;
import com.pulsetrade.model.Models.FieldIssue;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.model.Models.PositionItem;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.model.Models.TradeRecord;
import com.pulsetrade.provider.FinMindClient;
import com.pulsetrade.repo.TradeRepository;
import com.pulsetrade.repo.TradeRepository.TradeRow;
import com.pulsetrade.stream.MarketDataRouter;
import com.pulsetrade.web.ApiException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Manages trade records and computes moving-average cost basis, Taiwan fees/taxes,
 * and realized/unrealized/today P&L for the portfolio.
 */
@Service
public class PositionService {
    public static final UUID DEMO_USER_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final ZoneId TAIPEI_ZONE = ZoneId.of("Asia/Taipei");
    private static final Logger log = LoggerFactory.getLogger(PositionService.class);

    @FunctionalInterface
    public interface ExDividendLookup {
        double findCashDividendOnDate(String symbol, LocalDate tradeDate);
    }

    public record ReferencePriceResult(double referencePrice, boolean exDividendAdjusted, double cashDividendToday) {}

    private final TradeRepository tradeRepo;
    private final StockService stockService;
    private final MarketDataRouter router;
    private final double twFeeRate;
    private final double twFeeDiscount;
    private final double twMinFee;
    private final double twStockTaxRate;
    private final double twEtfTaxRate;
    private final ExDividendLookup exDividendLookup;
    private final Clock clock;
    private final Map<String, Double> exDividendDailyCache = new ConcurrentHashMap<>();

    @Autowired
    public PositionService(TradeRepository tradeRepo,
                           StockService stockService,
                           MarketDataRouter router,
                           ObjectProvider<FinMindClient> finMindClientProvider,
                           @Value("${pulsetrade.portfolio.tw-fee-rate:0.001425}") double twFeeRate,
                           @Value("${pulsetrade.portfolio.tw-fee-discount:0.6}") double twFeeDiscount,
                           @Value("${pulsetrade.portfolio.tw-min-fee:20.0}") double twMinFee,
                           @Value("${pulsetrade.portfolio.tw-stock-tax-rate:0.003}") double twStockTaxRate,
                           @Value("${pulsetrade.portfolio.tw-etf-tax-rate:0.001}") double twEtfTaxRate) {
        this(tradeRepo, stockService, router,
                twFeeRate, twFeeDiscount, twMinFee, twStockTaxRate, twEtfTaxRate,
                buildFinMindExDividendLookup(finMindClientProvider != null ? finMindClientProvider.getIfAvailable() : null),
                Clock.system(TAIPEI_ZONE));
    }

    public PositionService(TradeRepository tradeRepo,
                           StockService stockService,
                           MarketDataRouter router,
                           double twFeeRate,
                           double twFeeDiscount,
                           double twMinFee,
                           double twStockTaxRate,
                           double twEtfTaxRate) {
        this(tradeRepo, stockService, router,
                twFeeRate, twFeeDiscount, twMinFee, twStockTaxRate, twEtfTaxRate,
                (symbol, date) -> 0.0,
                Clock.system(TAIPEI_ZONE));
    }

    public PositionService(TradeRepository tradeRepo,
                           StockService stockService,
                           MarketDataRouter router,
                           double twFeeRate,
                           double twFeeDiscount,
                           double twMinFee,
                           double twStockTaxRate,
                           double twEtfTaxRate,
                           ExDividendLookup exDividendLookup,
                           Clock clock) {
        this.tradeRepo = tradeRepo;
        this.stockService = stockService;
        this.router = router;
        this.twFeeRate = twFeeRate;
        this.twFeeDiscount = twFeeDiscount;
        this.twMinFee = twMinFee;
        this.twStockTaxRate = twStockTaxRate;
        this.twEtfTaxRate = twEtfTaxRate;
        this.exDividendLookup = exDividendLookup != null ? exDividendLookup : (s, d) -> 0.0;
        this.clock = clock != null ? clock : Clock.system(TAIPEI_ZONE);
    }

    private static ExDividendLookup buildFinMindExDividendLookup(FinMindClient finMindClient) {
        if (finMindClient == null) {
            return (symbol, tradeDate) -> 0.0;
        }
        return (symbol, tradeDate) -> {
            try {
                List<DividendEvent> events = finMindClient.fetchDividendEvents(symbol, tradeDate.minusDays(7));
                if (events == null || events.isEmpty()) {
                    return 0.0;
                }
                String targetDate = tradeDate.toString();
                double totalCash = 0.0;
                for (DividendEvent ev : events) {
                    if (ev != null && targetDate.equals(ev.exDate()) && ev.cashDividend() > 0.0) {
                        totalCash += ev.cashDividend();
                    }
                }
                return totalCash;
            } catch (Exception e) {
                log.debug("Ex-dividend lookup failed for {} on {}: {}", symbol, tradeDate, e.toString());
                return 0.0;
            }
        };
    }

    public List<TradeRecord> listTrades() {
        return listTrades(DEMO_USER_ID);
    }

    public List<TradeRecord> listTrades(UUID userId) {
        return tradeRepo.findAllByUserDesc(userId).stream()
                .map(this::toRecord)
                .toList();
    }

    public TradeRecord createTrade(CreateTradeRequest req) {
        return createTrade(DEMO_USER_ID, req);
    }

    public TradeRecord createTrade(UUID userId, CreateTradeRequest req) {
        ValidatedTrade validated = validateAndPrepareTrade(req);
        if ("SELL".equals(validated.side)) {
            validateSellQuantity(userId, validated.stock.symbol(), validated.quantity, validated.tradedAt);
        }

        TradeRow saved = tradeRepo.insert(
                userId, validated.stock.symbol(), validated.side, validated.quantity,
                validated.price, validated.fee, validated.tax, validated.tradedAt, validated.note);
        return toRecord(saved, validated.stock);
    }

    public TradeRecord updateTrade(long id, CreateTradeRequest req) {
        return updateTrade(DEMO_USER_ID, id, req);
    }

    public TradeRecord updateTrade(UUID userId, long id, CreateTradeRequest req) {
        TradeRow existing = tradeRepo.findByIdAndUser(id, userId)
                .orElseThrow(() -> ApiException.tradeNotFound(id));
        ValidatedTrade validated = validateAndPrepareTrade(req);
        TradeRow updatedCandidate = new TradeRow(
                id, userId, validated.stock.symbol(), validated.side, validated.quantity,
                validated.price, validated.fee, validated.tax, validated.tradedAt, validated.note);

        // Validate updated symbol timeline for oversell
        List<TradeRow> targetTimeline = new ArrayList<>();
        for (TradeRow row : tradeRepo.findByUserAndSymbolAsc(userId, validated.stock.symbol())) {
            if (row.id() != id) {
                targetTimeline.add(row);
            }
        }
        targetTimeline.add(updatedCandidate);
        targetTimeline.sort(Comparator.comparing(TradeRow::tradedAt).thenComparingLong(TradeRow::id));
        replayTrades(targetTimeline);

        // If symbol changed, ensure removing the old trade does not cause oversell on the old symbol
        if (!existing.symbol().equals(validated.stock.symbol())) {
            List<TradeRow> oldTimeline = new ArrayList<>();
            for (TradeRow row : tradeRepo.findByUserAndSymbolAsc(userId, existing.symbol())) {
                if (row.id() != id) {
                    oldTimeline.add(row);
                }
            }
            replayTrades(oldTimeline);
        }

        TradeRow saved = tradeRepo.update(
                        id, userId, validated.stock.symbol(), validated.side, validated.quantity,
                        validated.price, validated.fee, validated.tax, validated.tradedAt, validated.note)
                .orElseThrow(() -> ApiException.tradeNotFound(id));
        return toRecord(saved, validated.stock);
    }

    public void deleteTrade(long id) {
        deleteTrade(DEMO_USER_ID, id);
    }

    public void deleteTrade(UUID userId, long id) {
        TradeRow existing = tradeRepo.findByIdAndUser(id, userId).orElse(null);
        if (existing != null && "BUY".equalsIgnoreCase(existing.side())) {
            List<TradeRow> remaining = new ArrayList<>();
            for (TradeRow row : tradeRepo.findByUserAndSymbolAsc(userId, existing.symbol())) {
                if (row.id() != id) {
                    remaining.add(row);
                }
            }
            replayTrades(remaining);
        }
        if (!tradeRepo.deleteByIdAndUser(id, userId)) {
            throw ApiException.tradeNotFound(id);
        }
    }

    private ValidatedTrade validateAndPrepareTrade(CreateTradeRequest req) {
        if (req == null) {
            throw ApiException.validation(List.of(new FieldIssue("body", "must not be null")));
        }
        String side = req.side() == null ? "" : req.side().trim().toUpperCase(Locale.ROOT);
        if (!"BUY".equals(side) && !"SELL".equals(side)) {
            throw ApiException.validation(List.of(new FieldIssue("side", "must be BUY or SELL")));
        }
        if (req.quantity() < 1) {
            throw ApiException.validation(List.of(new FieldIssue("quantity", "must be at least 1")));
        }
        if (req.price() <= 0) {
            throw ApiException.validation(List.of(new FieldIssue("price", "must be positive")));
        }
        if (req.fee() != null && req.fee() < 0) {
            throw ApiException.validation(List.of(new FieldIssue("fee", "must be >= 0")));
        }
        if (req.tax() != null && req.tax() < 0) {
            throw ApiException.validation(List.of(new FieldIssue("tax", "must be >= 0")));
        }

        Stock stock = stockService.get(req.symbol());
        boolean tw = isTaiwanStock(stock);
        boolean etf = isEtf(stock);
        double grossAmount = req.price() * req.quantity();

        double fee = req.fee() != null
                ? req.fee()
                : (tw ? calculateTwFee(grossAmount) : 0.0);
        double tax = req.tax() != null
                ? req.tax()
                : ((tw && "SELL".equals(side)) ? calculateTwTax(grossAmount, etf) : 0.0);

        Instant tradedAt = req.tradedAt() != null ? req.tradedAt() : Instant.now();
        String note = req.note() == null ? null : req.note().trim();
        if (note != null && note.length() > 255) {
            note = note.substring(0, 255);
        }
        return new ValidatedTrade(stock, side, req.quantity(), req.price(), fee, tax, tradedAt, note);
    }

    public PortfolioSummary getPortfolio(boolean isAdmin) {
        return getPortfolio(DEMO_USER_ID, isAdmin);
    }

    public PortfolioSummary getPortfolio(UUID userId, boolean isAdmin) {
        List<TradeRow> allTrades = tradeRepo.findAllByUserAsc(userId);
        Map<String, List<TradeRow>> bySymbol = new LinkedHashMap<>();
        for (TradeRow row : allTrades) {
            bySymbol.computeIfAbsent(row.symbol(), k -> new ArrayList<>()).add(row);
        }

        List<PositionItem> positions = new ArrayList<>();
        double totalMarketValue = 0.0;
        double totalCost = 0.0;
        double totalTodayPnl = 0.0;
        double totalPrevMarketValue = 0.0;
        double totalUnrealizedPnl = 0.0;
        double totalRealizedPnl = 0.0;
        int winningCount = 0;
        double winningAmount = 0.0;
        int losingCount = 0;
        double losingAmount = 0.0;

        for (Map.Entry<String, List<TradeRow>> entry : bySymbol.entrySet()) {
            String symbol = entry.getKey();
            PositionCalc calc = replayTrades(entry.getValue());
            totalRealizedPnl += calc.realizedPnl;

            if (calc.heldQty <= 0) {
                continue;
            }

            Stock stock = stockService.find(symbol).orElse(null);
            String name = stock != null ? stock.name() : symbol;
            String market = stock != null ? stock.market() : inferMarketFromSymbol(symbol);
            String currency = stock != null ? stock.currency() : ("US".equals(market) ? "USD" : "TWD");
            boolean tw = isTaiwanMarket(market);
            boolean etf = stock != null ? isEtf(stock) : symbol.startsWith("00");

            double currentPrice = calc.avgCost;
            double prevClose = calc.avgCost;
            String quoteSource = "FALLBACK";
            boolean stale = true;
            Instant quoteTimestamp = null;
            try {
                Quote quote = router.resolveQuote(symbol, isAdmin);
                if (quote != null && quote.price() > 0) {
                    currentPrice = quote.price();
                    prevClose = quote.prevClose() > 0 ? quote.prevClose() : currentPrice;
                    quoteSource = (quote.source() != null && !quote.source().isBlank()) ? quote.source() : "LIVE";
                    stale = quote.stale();
                    quoteTimestamp = quote.timestamp();
                }
            } catch (Exception e) {
                log.debug("Quote unavailable for {}, falling back to avgCost: {}", symbol, e.toString());
            }

            double cashDividendToday = tw ? lookupCashDividendToday(symbol) : 0.0;
            ReferencePriceResult refResult = resolveReferencePrice(prevClose, quoteSource, cashDividendToday);
            double referencePrice = refResult.referencePrice();

            double marketValue = currentPrice * calc.heldQty;
            double estSellFee = tw ? calculateTwFee(marketValue) : 0.0;
            double estSellTax = tw ? calculateTwTax(marketValue, etf) : 0.0;
            double unrealizedPnl = marketValue - calc.costBasis - estSellFee - estSellTax;
            double unrealizedPnlPercent = calc.costBasis > 0.0 ? (unrealizedPnl / calc.costBasis) * 100.0 : 0.0;
            double todayPnl = (currentPrice - referencePrice) * calc.heldQty;
            double prevMarketValue = referencePrice * calc.heldQty;
            double todayPnlPercent = prevMarketValue > 0.0 ? (todayPnl / prevMarketValue) * 100.0 : 0.0;

            if (unrealizedPnl > 0.0) {
                winningCount++;
                winningAmount += unrealizedPnl;
            } else if (unrealizedPnl < 0.0) {
                losingCount++;
                losingAmount += unrealizedPnl;
            }

            totalMarketValue += marketValue;
            totalCost += calc.costBasis;
            totalTodayPnl += todayPnl;
            totalPrevMarketValue += prevMarketValue;
            totalUnrealizedPnl += unrealizedPnl;

            positions.add(new PositionItem(
                    symbol,
                    name,
                    market,
                    currency,
                    calc.heldQty,
                    round4(calc.avgCost),
                    round4(currentPrice),
                    round4(prevClose),
                    round2(marketValue),
                    round2(calc.costBasis),
                    round2(todayPnl),
                    round2(todayPnlPercent),
                    round2(unrealizedPnl),
                    round2(unrealizedPnlPercent),
                    round2(calc.realizedPnl),
                    round4(referencePrice),
                    refResult.exDividendAdjusted(),
                    round4(refResult.cashDividendToday()),
                    quoteSource,
                    stale,
                    quoteTimestamp
            ));
        }

        double totalTodayPnlPercent = totalPrevMarketValue > 0.0 ? (totalTodayPnl / totalPrevMarketValue) * 100.0 : 0.0;
        double totalUnrealizedPnlPercent = totalCost > 0.0 ? (totalUnrealizedPnl / totalCost) * 100.0 : 0.0;

        return new PortfolioSummary(
                Instant.now(),
                round2(totalMarketValue),
                round2(totalCost),
                round2(totalTodayPnl),
                round2(totalTodayPnlPercent),
                round2(totalUnrealizedPnl),
                round2(totalUnrealizedPnlPercent),
                round2(totalRealizedPnl),
                winningCount,
                round2(winningAmount),
                losingCount,
                round2(losingAmount),
                positions
        );
    }

    /**
     * Resolves today's reference price for P&amp;L calculation, handling Taiwan ex-dividend days.
     * <ul>
     *   <li>When {@code quoteSource} is LIVE or REF (TWSE MIS / Fubon), the upstream {@code prevClose}
     *       already reflects the official ex-dividend reference price (平盤參考價), so we do not double-subtract.</li>
     *   <li>When {@code quoteSource} is CACHE, CLOSE, DB, or FALLBACK on an ex-dividend day,
     *       we subtract {@code cashDividendToday} from {@code prevClose} (clamped at 0.01).</li>
     * </ul>
     */
    public ReferencePriceResult resolveReferencePrice(double prevClose, String quoteSource, double cashDividendToday) {
        if (cashDividendToday <= 0.0 || prevClose <= 0.0) {
            return new ReferencePriceResult(prevClose, false, 0.0);
        }
        String src = quoteSource == null ? "" : quoteSource.trim().toUpperCase(Locale.ROOT);
        boolean upstreamAlreadyAdjusted = "LIVE".equals(src) || "REF".equals(src);
        if (upstreamAlreadyAdjusted) {
            return new ReferencePriceResult(prevClose, true, cashDividendToday);
        }
        double adjusted = Math.max(0.01, round4(prevClose - cashDividendToday));
        return new ReferencePriceResult(adjusted, true, cashDividendToday);
    }

    private double lookupCashDividendToday(String symbol) {
        LocalDate today = LocalDate.now(clock.withZone(TAIPEI_ZONE));
        String cacheKey = symbol + ":" + today;
        return exDividendDailyCache.computeIfAbsent(cacheKey, k -> {
            double val = exDividendLookup.findCashDividendOnDate(symbol, today);
            return val > 0.0 ? val : 0.0;
        });
    }

    public double calculateTwFee(double amount) {
        if (amount <= 0.0) {
            return 0.0;
        }
        BigDecimal raw = BigDecimal.valueOf(amount)
                .multiply(BigDecimal.valueOf(twFeeRate))
                .multiply(BigDecimal.valueOf(twFeeDiscount));
        double floored = raw.setScale(0, RoundingMode.FLOOR).doubleValue();
        return Math.max(twMinFee, floored);
    }

    public double calculateTwTax(double amount, boolean isEtf) {
        if (amount <= 0.0) {
            return 0.0;
        }
        double rate = isEtf ? twEtfTaxRate : twStockTaxRate;
        BigDecimal raw = BigDecimal.valueOf(amount).multiply(BigDecimal.valueOf(rate));
        return raw.setScale(0, RoundingMode.FLOOR).doubleValue();
    }

    private void validateSellQuantity(UUID userId, String symbol, long sellQty, Instant tradedAt) {
        List<TradeRow> existing = new ArrayList<>(tradeRepo.findByUserAndSymbolAsc(userId, symbol));
        TradeRow candidate = new TradeRow(Long.MAX_VALUE, userId, symbol, "SELL", sellQty, 1.0, 0.0, 0.0, tradedAt, null);
        existing.add(candidate);
        existing.sort(Comparator.comparing(TradeRow::tradedAt).thenComparingLong(TradeRow::id));
        replayTrades(existing);
    }

    private PositionCalc replayTrades(List<TradeRow> trades) {
        long heldQty = 0L;
        double costBasis = 0.0;
        double avgCost = 0.0;
        double realizedPnl = 0.0;

        for (TradeRow t : trades) {
            if ("BUY".equalsIgnoreCase(t.side())) {
                costBasis += t.price() * t.quantity() + t.fee();
                heldQty += t.quantity();
                avgCost = costBasis / heldQty;
            } else if ("SELL".equalsIgnoreCase(t.side())) {
                if (t.quantity() > heldQty) {
                    throw ApiException.validation(List.of(
                            new FieldIssue("quantity",
                                    "賣出股數 (" + t.quantity() + ") 超過目前持有股數 (" + heldQty
                                            + ") (sell quantity exceeds held position)")));
                }
                double proceeds = t.price() * t.quantity() - t.fee() - t.tax();
                double soldCost = avgCost * t.quantity();
                realizedPnl += proceeds - soldCost;
                costBasis = Math.max(0.0, costBasis - soldCost);
                heldQty -= t.quantity();
                if (heldQty == 0L) {
                    costBasis = 0.0;
                    avgCost = 0.0;
                }
            }
        }
        return new PositionCalc(heldQty, costBasis, avgCost, realizedPnl);
    }

    private TradeRecord toRecord(TradeRow row) {
        Stock stock = stockService.find(row.symbol()).orElse(null);
        return toRecord(row, stock);
    }

    private TradeRecord toRecord(TradeRow row, Stock stock) {
        String name = stock != null ? stock.name() : row.symbol();
        String market = stock != null ? stock.market() : inferMarketFromSymbol(row.symbol());
        return new TradeRecord(
                row.id(),
                row.symbol(),
                name,
                market,
                row.side(),
                row.quantity(),
                row.price(),
                row.fee(),
                row.tax(),
                row.tradedAt(),
                row.note()
        );
    }

    private static boolean isTaiwanStock(Stock stock) {
        return stock != null && isTaiwanMarket(stock.market());
    }

    private static boolean isTaiwanMarket(String market) {
        return "TWSE".equalsIgnoreCase(market) || "TPEX".equalsIgnoreCase(market);
    }

    private static boolean isEtf(Stock stock) {
        return "ETF".equalsIgnoreCase(stock.type()) || stock.symbol().startsWith("00");
    }

    private static String inferMarketFromSymbol(String symbol) {
        if (symbol == null) return "US";
        if (symbol.endsWith(".TWO")) return "TPEX";
        if (symbol.endsWith(".TW")) return "TWSE";
        return "US";
    }

    private static double round2(double v) {
        if (Double.isNaN(v) || Double.isInfinite(v)) return 0.0;
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    private static double round4(double v) {
        if (Double.isNaN(v) || Double.isInfinite(v)) return 0.0;
        return BigDecimal.valueOf(v).setScale(4, RoundingMode.HALF_UP).doubleValue();
    }

    private record PositionCalc(long heldQty, double costBasis, double avgCost, double realizedPnl) {}

    private record ValidatedTrade(Stock stock, String side, long quantity, double price,
                                  double fee, double tax, Instant tradedAt, String note) {}
}
