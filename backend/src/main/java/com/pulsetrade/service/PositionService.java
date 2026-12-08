package com.pulsetrade.service;

import com.pulsetrade.model.Models.CreateTradeRequest;
import com.pulsetrade.model.Models.FieldIssue;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.model.Models.PositionItem;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.model.Models.TradeRecord;
import com.pulsetrade.repo.TradeRepository;
import com.pulsetrade.repo.TradeRepository.TradeRow;
import com.pulsetrade.stream.MarketDataRouter;
import com.pulsetrade.web.ApiException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
    private static final Logger log = LoggerFactory.getLogger(PositionService.class);

    private final TradeRepository tradeRepo;
    private final StockService stockService;
    private final MarketDataRouter router;
    private final double twFeeRate;
    private final double twFeeDiscount;
    private final double twMinFee;
    private final double twStockTaxRate;
    private final double twEtfTaxRate;

    @Autowired
    public PositionService(TradeRepository tradeRepo,
                           StockService stockService,
                           MarketDataRouter router,
                           @Value("${pulsetrade.portfolio.tw-fee-rate:0.001425}") double twFeeRate,
                           @Value("${pulsetrade.portfolio.tw-fee-discount:0.6}") double twFeeDiscount,
                           @Value("${pulsetrade.portfolio.tw-min-fee:20.0}") double twMinFee,
                           @Value("${pulsetrade.portfolio.tw-stock-tax-rate:0.003}") double twStockTaxRate,
                           @Value("${pulsetrade.portfolio.tw-etf-tax-rate:0.001}") double twEtfTaxRate) {
        this.tradeRepo = tradeRepo;
        this.stockService = stockService;
        this.router = router;
        this.twFeeRate = twFeeRate;
        this.twFeeDiscount = twFeeDiscount;
        this.twMinFee = twMinFee;
        this.twStockTaxRate = twStockTaxRate;
        this.twEtfTaxRate = twEtfTaxRate;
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

        if ("SELL".equals(side)) {
            validateSellQuantity(userId, stock.symbol(), req.quantity(), tradedAt);
        }

        TradeRow saved = tradeRepo.insert(
                userId, stock.symbol(), side, req.quantity(),
                req.price(), fee, tax, tradedAt, note);
        return toRecord(saved, stock);
    }

    public void deleteTrade(long id) {
        deleteTrade(DEMO_USER_ID, id);
    }

    public void deleteTrade(UUID userId, long id) {
        if (!tradeRepo.deleteByIdAndUser(id, userId)) {
            throw ApiException.tradeNotFound(id);
        }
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
            try {
                Quote quote = router.resolveQuote(symbol, isAdmin);
                if (quote != null && quote.price() > 0) {
                    currentPrice = quote.price();
                    prevClose = quote.prevClose() > 0 ? quote.prevClose() : currentPrice;
                }
            } catch (Exception e) {
                log.debug("Quote unavailable for {}, falling back to avgCost: {}", symbol, e.toString());
            }

            double marketValue = currentPrice * calc.heldQty;
            double estSellFee = tw ? calculateTwFee(marketValue) : 0.0;
            double estSellTax = tw ? calculateTwTax(marketValue, etf) : 0.0;
            double unrealizedPnl = marketValue - calc.costBasis - estSellFee - estSellTax;
            double unrealizedPnlPercent = calc.costBasis > 0.0 ? (unrealizedPnl / calc.costBasis) * 100.0 : 0.0;
            double todayPnl = (currentPrice - prevClose) * calc.heldQty;
            double prevMarketValue = prevClose * calc.heldQty;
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
                    round2(calc.realizedPnl)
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
                            new FieldIssue("quantity", "sell quantity exceeds held position")));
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
}
