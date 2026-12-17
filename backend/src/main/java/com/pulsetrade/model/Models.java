package com.pulsetrade.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** API/WebSocket payload records (see docs/en/API_SPEC.md and docs/zh-TW/PHASE4_SPEC.md). */
public final class Models {
    private Models() {}

    public record Stock(String symbol, String name, String type, String exchange, String currency,
                        long sharesOutstanding, int priceScale, @JsonIgnore BigDecimal basePrice,
                        String market) {
        public Stock {
            if (market == null || market.isBlank()) {
                market = inferMarket(type, exchange);
            }
        }

        public Stock(String symbol, String name, String type, String exchange, String currency,
                     long sharesOutstanding, int priceScale, BigDecimal basePrice) {
            this(symbol, name, type, exchange, currency, sharesOutstanding, priceScale, basePrice,
                    inferMarket(type, exchange));
        }

        private static String inferMarket(String type, String exchange) {
            if ("INDEX".equals(type)) return "INDEX";
            if ("TWSE".equals(exchange)) return "TWSE";
            if ("TPEX".equals(exchange)) return "TPEX";
            return "US";
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Quote(String symbol, long seq, Instant timestamp, double price, double bid, double ask,
                        double spread, int bidSize, int askSize, double open, double high, double low,
                        double prevClose, double change, double changePercent, long volume, long marketCap,
                        String currency, String source, boolean stale) {
        public Quote {
            if (source == null || source.isBlank()) {
                source = "SIM";
            }
        }

        public Quote(String symbol, long seq, Instant timestamp, double price, double bid, double ask,
                     double spread, int bidSize, int askSize, double open, double high, double low,
                     double prevClose, double change, double changePercent, long volume, long marketCap,
                     String currency) {
            this(symbol, seq, timestamp, price, bid, ask, spread, bidSize, askSize, open, high, low,
                    prevClose, change, changePercent, volume, marketCap, currency, "SIM", false);
        }
    }

    public record QuoteList(List<Quote> quotes, Instant asOf) {}

    public record QuoteSummary(String symbol, double price, double change, double changePercent, long volume) {}

    public record MarketOverview(Instant timestamp, int advancers, int decliners, int unchanged,
                                 List<QuoteSummary> quotes) {}

    public record MarketIndex(String symbol, String name, String region, double price, double change,
                              double changePercent, double open, double high, double low,
                              double prevClose, long volume, Instant timestamp, String source, boolean stale) {}

    public record MarketsOverview(Instant timestamp, List<MarketIndex> tw, List<MarketIndex> us,
                                  List<MarketIndex> intl) {}

    public record DepthLevel(double price, int size) {}

    public record Depth(String symbol, Instant timestamp, List<DepthLevel> bids, List<DepthLevel> asks) {}

    /** Historical candle; {@code time} is UTC epoch seconds. */
    public record Candle(long time, Instant timestamp, double open, double high, double low, double close,
                         long volume) {}

    public record CandleResponse(String symbol, String interval, int count, List<Candle> candles) {}

    public record CandleUpdate(String symbol, String interval, long time, double open, double high, double low,
                               double close, long volume, @JsonProperty("isClosed") boolean isClosed) {}

    public record WatchlistItem(String symbol, int position, Instant addedAt) {}

    public record Watchlist(UUID id, String name, List<WatchlistItem> items) {}

    public record AddWatchlistItemRequest(@NotBlank String symbol) {}

    public record CreateWatchlistRequest(@NotBlank String name) {}

    public record RenameWatchlistRequest(@NotBlank String name) {}

    public record FieldIssue(String field, String message) {}

    public record InstitutionalFlow(String date, long foreignNet, long trustNet, long dealerNet,
                                    long totalNet, long totalBuy, long totalSell) {}

    public record InstitutionalResponse(String symbol, String source, int count,
                                        List<InstitutionalFlow> flows) {}

    public record MonthlyRevenue(String yearMonth, long revenue, Double yoyPercent, Double momPercent) {}

    public record PerPbrPoint(String date, double pe, double pb, double dividendYield) {}

    public record DividendYear(int year, double cashDividend, double stockDividend) {}

    public record ForeignHoldingPoint(String date, double foreignRatio, double remainingRatio) {}

    public record FinancialQuarter(String quarter, double revenue, Double grossMargin,
                                   Double operatingMargin, Double netMargin, Double eps) {}

    public record FundamentalsResponse(String symbol, String source,
                                       List<MonthlyRevenue> revenues,
                                       List<PerPbrPoint> valuations,
                                       List<DividendYear> dividends,
                                       List<ForeignHoldingPoint> foreignHoldings,
                                       List<FinancialQuarter> financials) {}

    public record FeedStatus(String role, String activeSource, boolean fubonAlive, Instant lastHeartbeat) {}

    public record CreateTradeRequest(@NotBlank String symbol, @NotBlank String side, @Min(1) long quantity,
                                     @DecimalMin("0.0001") double price, Double fee, Double tax,
                                     Instant tradedAt, String note) {}

    public record TradeRecord(long id, String symbol, String name, String market, String side,
                              long quantity, double price, double fee, double tax,
                              Instant tradedAt, String note) {}

    public record PositionItem(String symbol, String name, String market, String currency, long quantity,
                               double avgCost, double currentPrice, double prevClose, double marketValue,
                               double costBasis, double todayPnl, double todayPnlPercent,
                               double unrealizedPnl, double unrealizedPnlPercent, double realizedPnl,
                               double referencePrice, boolean exDividendAdjusted, double cashDividendToday,
                               String quoteSource, boolean stale, Instant quoteTimestamp) {
        public PositionItem(String symbol, String name, String market, String currency, long quantity,
                            double avgCost, double currentPrice, double prevClose, double marketValue,
                            double costBasis, double todayPnl, double todayPnlPercent,
                            double unrealizedPnl, double unrealizedPnlPercent, double realizedPnl) {
            this(symbol, name, market, currency, quantity, avgCost, currentPrice, prevClose, marketValue,
                    costBasis, todayPnl, todayPnlPercent, unrealizedPnl, unrealizedPnlPercent, realizedPnl,
                    prevClose, false, 0.0, "LIVE", false, null);
        }
    }

    public record PortfolioSummary(Instant asOf, double totalMarketValue, double totalCost,
                                   double todayPnl, double todayPnlPercent, double unrealizedPnl,
                                   double unrealizedPnlPercent, double realizedPnl,
                                   int winningCount, double winningAmount,
                                   int losingCount, double losingAmount,
                                   List<PositionItem> positions) {}

    public record DailyReport(long id, String reportDate, String market, String contentMd,
                              Object dataSnapshot, String generatedBy, Instant createdAt) {}

    public record HeavyweightItem(String symbol, String name, String sector, double weightPercent,
                                  double price, double change, double changePercent, long volume,
                                  double turnoverBillion, double contributionPoints, String source) {}

    public record HeavyweightsResponse(Instant timestamp, double indexPrice, double indexChange,
                                       double indexChangePercent, double totalContribution,
                                       int upCount, int downCount, int flatCount,
                                       List<HeavyweightItem> items) {}

    public record SectorFlowStock(String symbol, String name, double price, double changePercent,
                                  double flowBillion) {}

    public record SectorFlowItem(String sector, String category, double netFlowBillion,
                                 double momentumBillion, double avgChangePercent,
                                 int upCount, int downCount, String quadrant,
                                 List<SectorFlowStock> topStocks) {}

    public record SectorFlowsResponse(Instant timestamp, String tradeDate, List<SectorFlowItem> sectors) {}

    public record ConcentrationItem(String symbol, String name, double weightPercent, double marketValue) {}

    public record ConcentrationAnalysis(double top3Percent, double restPercent, List<ConcentrationItem> topItems,
                                        String summary, String advice) {}

    public record LookThroughItem(String symbol, String name, double directPercent, double etfPercent,
                                  double totalPercent, List<String> etfSources) {}

    public record EtfLookThroughAnalysis(String headline, String advice, List<LookThroughItem> exposures) {}

    public record QuadrantPoint(String symbol, String name, double weightPercent, double pnlPercent,
                                double pnlAmount, String quadrant) {}

    public record QuadrantAnalysis(double largeThresholdPercent, int largeWinningCount,
                                   double largeWinningAssetPercent, int dangerCount,
                                   String headline, List<QuadrantPoint> points) {}

    public record StressScenario(String label, String sublabel, double impactAmount, double impactPercent) {}

    public record StressTestAnalysis(String headline, double twDrop5Impact, double twDrop10Impact,
                                     double portfolioBeta, List<StressScenario> scenarios) {}

    public record PricePositionItem(String symbol, String name, double price, double changePercent,
                                    double drawdownFrom52wHighPercent, boolean belowMa20, boolean belowMa60,
                                    double monthChangePercent, List<String> tags, String advice,
                                    List<Double> sparkline) {}

    public record PricePositionsAnalysis(int pullbackCount, int belowMa20Count, String headline,
                                         List<PricePositionItem> items) {}

    public record PerformanceRow(String symbol, String name, boolean isBenchmark,
                                 Double week1, Double month1, Double quarter1) {}

    public record PerformanceAnalysis(String headline, List<PerformanceRow> rows) {}

    public record PortfolioHealthResponse(Instant asOf, double totalMarketValue, int positionCount,
                                          ConcentrationAnalysis concentration,
                                          EtfLookThroughAnalysis etfLookThrough,
                                          QuadrantAnalysis quadrant,
                                          StressTestAnalysis stressTest,
                                          PricePositionsAnalysis pricePositions,
                                          PerformanceAnalysis performance) {}

    public record StockNewsItem(String date, String title, String source, String link) {}

    public record DividendEvent(String exDate, int year, int month, double cashDividend) {}

    public record AttributionItem(String symbol, String name, double todayPnl,
                                  double changePercent, double weightPercent) {}

    public record TodayPulse(double upAssetPercent, double downAssetPercent, double totalMarketValue,
                             double peakRatioPercent, double todayPnl, double todayPnlPercent,
                             double indexChangePercent, double vsIndexPercent,
                             String headline, List<AttributionItem> attributions) {}

    public record EquityPoint(String date, double portfolioValue, double portfolioReturnPercent,
                              double benchmarkReturnPercent, double drawdownPercent) {}

    public record EquityCurveSection(double currentDrawdownPercent, String drawdownHeadline,
                                     String drawdownAdvice, double vsBenchmark1mPercent,
                                     String vsBenchmarkHeadline, List<EquityPoint> points) {}

    public record MonthlyDividendContributor(String symbol, String name, double amount) {}

    public record MonthlyDividendBar(int month, double amount, List<MonthlyDividendContributor> contributors) {}

    public record DividendEventItem(String symbol, String name, String exDate,
                                    double cashPerShare, double estimatedAmount) {}

    public record PortfolioDividendsSection(double estimatedAnnualTotal, double monthlyAverage,
                                            double portfolioYieldPercent, String headline,
                                            List<MonthlyDividendBar> monthlyBars,
                                            List<DividendEventItem> events) {}

    public record RevenueMonthBar(String yearMonth, double revenueBillion, Double yoyPercent) {}

    public record HoldingRevenueItem(String symbol, String name, String latestMonth,
                                     double revenueBillion, Double yoyPercent, Double momPercent,
                                     int growthStreakMonths, double holdingPnlPercent,
                                     String advice, List<RevenueMonthBar> history12m) {}

    public record HoldingNewsItem(String symbol, String name, double weightPercent,
                                  double unrealizedPnlPercent, String date, String title,
                                  String source, String link) {}

    public record PortfolioInsightsResponse(Instant asOf,
                                            TodayPulse todayPulse,
                                            EquityCurveSection equityCurve,
                                            PortfolioDividendsSection dividends,
                                            List<HoldingRevenueItem> revenues,
                                            List<HoldingNewsItem> news,
                                            List<String> reminders) {}

    // Market News & AI Product Flow Briefing
    public record MarketNewsItem(String id, String title, String summary, String category,
                                 String source, String link, Instant publishedAt) {}

    public record ProductFlowTheme(String theme, String direction, String driver,
                                   String supplyChainImpact, List<String> relatedSymbols) {}

    public record MarketNewsBriefingResponse(Instant asOf,
                                             String generatedBy,
                                             String headline,
                                             List<String> keyTakeaways,
                                             List<ProductFlowTheme> productFlows,
                                             List<MarketNewsItem> news,
                                             List<String> sourcesUsed) {}
}
