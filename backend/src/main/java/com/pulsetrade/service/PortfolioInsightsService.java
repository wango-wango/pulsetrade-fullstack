package com.pulsetrade.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.market.MarketSyncService;
import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.AttributionItem;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.CandleResponse;
import com.pulsetrade.model.Models.DividendEvent;
import com.pulsetrade.model.Models.DividendEventItem;
import com.pulsetrade.model.Models.EquityCurveSection;
import com.pulsetrade.model.Models.EquityPoint;
import com.pulsetrade.model.Models.FundamentalsResponse;
import com.pulsetrade.model.Models.HoldingNewsItem;
import com.pulsetrade.model.Models.HoldingRevenueItem;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.MarketsOverview;
import com.pulsetrade.model.Models.MonthlyDividendBar;
import com.pulsetrade.model.Models.MonthlyDividendContributor;
import com.pulsetrade.model.Models.MonthlyRevenue;
import com.pulsetrade.model.Models.PortfolioDividendsSection;
import com.pulsetrade.model.Models.PortfolioInsightsResponse;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.model.Models.PositionItem;
import com.pulsetrade.model.Models.RevenueMonthBar;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.model.Models.StockNewsItem;
import com.pulsetrade.model.Models.TodayPulse;
import com.pulsetrade.provider.FinMindClient;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * Computes Phase 2 portfolio insights &amp; dynamic feed:
 * today's pulse &amp; attribution, equity curve vs ^TWII with drawdown,
 * 12-month dividend calendar, holding monthly revenue tracker, news feed, and reminders.
 */
@Service
public class PortfolioInsightsService {
    private static final Logger log = LoggerFactory.getLogger(PortfolioInsightsService.class);

    static final String NEWS_KEY_PREFIX = "news:";
    static final String DIV_EVENTS_KEY_PREFIX = "div-events:";
    private static final Duration NEWS_CACHE_TTL = Duration.ofHours(2);
    private static final Duration DIV_EVENTS_CACHE_TTL = Duration.ofHours(24);
    private static final int DAILY_CANDLE_LIMIT = 260;
    private static final int MAX_EQUITY_POINTS = 240;
    private static final int ONE_MONTH_TRADING_DAYS = 21;
    private static final int MAX_NEWS_POSITIONS = 6;
    private static final int MAX_NEWS_ITEMS = 12;
    private static final String BENCHMARK_SYMBOL = "^TWII";

    private static final TypeReference<List<StockNewsItem>> NEWS_LIST_TYPE = new TypeReference<>() {};
    private static final TypeReference<List<DividendEvent>> DIV_EVENT_LIST_TYPE = new TypeReference<>() {};

    private final PositionService positionService;
    private final CandleService candleService;
    private final AnalyticsService analyticsService;
    private final StockService stockService;
    private final FinMindClient finMindClient;
    private final Optional<MarketSyncService> marketSyncService;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;

    public PortfolioInsightsService(PositionService positionService,
                                    CandleService candleService,
                                    AnalyticsService analyticsService,
                                    StockService stockService,
                                    FinMindClient finMindClient,
                                    Optional<MarketSyncService> marketSyncService,
                                    StringRedisTemplate redis,
                                    ObjectMapper mapper) {
        this.positionService = positionService;
        this.candleService = candleService;
        this.analyticsService = analyticsService;
        this.stockService = stockService;
        this.finMindClient = finMindClient;
        this.marketSyncService = marketSyncService;
        this.redis = redis;
        this.mapper = mapper;
    }

    public PortfolioInsightsResponse getInsights(boolean isAdmin) {
        return buildInsights(positionService.getPortfolio(isAdmin));
    }

    public PortfolioInsightsResponse getInsights(UUID userId, boolean isAdmin) {
        return buildInsights(positionService.getPortfolio(userId, isAdmin));
    }

    private PortfolioInsightsResponse buildInsights(PortfolioSummary summary) {
        Instant asOf = summary != null && summary.asOf() != null ? summary.asOf() : Instant.now();

        if (summary == null || summary.positions() == null || summary.positions().isEmpty()) {
            return emptyResponse(asOf);
        }

        List<PositionItem> sorted = summary.positions().stream()
                .filter(p -> p != null && p.marketValue() > 0.0)
                .sorted(Comparator.comparingDouble(PositionItem::marketValue).reversed()
                        .thenComparing(PositionItem::symbol))
                .toList();

        double totalMarketValue = sorted.stream().mapToDouble(PositionItem::marketValue).sum();
        if (sorted.isEmpty() || totalMarketValue <= 0.0) {
            return emptyResponse(asOf);
        }

        EquityCurveResult equityResult = buildEquityCurve(sorted);
        TodayPulse todayPulse = buildTodayPulse(summary, sorted, totalMarketValue, equityResult.peakRatioPercent());
        PortfolioDividendsSection dividends = buildDividends(sorted, totalMarketValue);
        List<HoldingRevenueItem> revenues = buildRevenues(sorted);
        List<HoldingNewsItem> news = buildNews(sorted, totalMarketValue);
        List<String> reminders = buildReminders(todayPulse, revenues, news, dividends);

        return new PortfolioInsightsResponse(
                asOf,
                todayPulse,
                equityResult.section(),
                dividends,
                revenues,
                news,
                reminders
        );
    }

    private PortfolioInsightsResponse emptyResponse(Instant asOf) {
        String emptyMsg = "目前尚無庫存部位，新增交易後即可查看即時動態與洞察。";
        return new PortfolioInsightsResponse(
                asOf,
                new TodayPulse(0.0, 0.0, 0.0, 100.0, 0.0, 0.0, 0.0, 0.0, emptyMsg, List.of()),
                new EquityCurveSection(0.0, emptyMsg, "", 0.0, "", List.of()),
                new PortfolioDividendsSection(0.0, 0.0, 0.0, "目前尚無庫存部位，無法估算年度配息。", List.of(), List.of()),
                List.of(),
                List.of(),
                List.of()
        );
    }

    private TodayPulse buildTodayPulse(PortfolioSummary summary,
                                       List<PositionItem> sorted,
                                       double totalMarketValue,
                                       double peakRatioPercent) {
        double upAssetValue = 0.0;
        double downAssetValue = 0.0;
        List<AttributionItem> attributions = new ArrayList<>(sorted.size());

        for (PositionItem p : sorted) {
            if (p.todayPnl() > 0.0) {
                upAssetValue += p.marketValue();
            } else if (p.todayPnl() < 0.0) {
                downAssetValue += p.marketValue();
            }
            double weight = round2((p.marketValue() / totalMarketValue) * 100.0);
            attributions.add(new AttributionItem(
                    p.symbol(),
                    p.name(),
                    round2(p.todayPnl()),
                    round2(p.todayPnlPercent()),
                    weight
            ));
        }

        attributions.sort(Comparator.comparingDouble((AttributionItem a) -> Math.abs(a.todayPnl())).reversed()
                .thenComparingDouble(AttributionItem::todayPnl)
                .thenComparing(AttributionItem::symbol));

        double upAssetPercent = round2((upAssetValue / totalMarketValue) * 100.0);
        double downAssetPercent = round2((downAssetValue / totalMarketValue) * 100.0);
        double indexChangePercent = round2(resolveTwiiChangePercent());
        double todayPnl = round2(summary.todayPnl());
        double todayPnlPercent = round2(summary.todayPnlPercent());
        double vsIndexPercent = round2(todayPnlPercent - indexChangePercent);

        String headline;
        if (todayPnl > 0.0) {
            String rel = vsIndexPercent >= 0.0 ? "領先" : "落後";
            headline = String.format(Locale.US,
                    "今日資產上漲 %+.2f%%（%+,.0f 元），%s大盤 %.2f%%",
                    todayPnlPercent, todayPnl, rel, Math.abs(vsIndexPercent));
        } else if (todayPnl < 0.0) {
            String rel = vsIndexPercent >= 0.0 ? "仍優於" : "落後";
            headline = String.format(Locale.US,
                    "今日資產回檔 %.2f%%（%,.0f 元），%s大盤 %.2f%%",
                    todayPnlPercent, todayPnl, rel, Math.abs(vsIndexPercent));
        } else {
            headline = "今日持股表現大致平盤，靜待盤面方向明朗";
        }

        return new TodayPulse(
                upAssetPercent,
                downAssetPercent,
                round2(totalMarketValue),
                peakRatioPercent,
                todayPnl,
                todayPnlPercent,
                indexChangePercent,
                vsIndexPercent,
                headline,
                attributions
        );
    }

    private double resolveTwiiChangePercent() {
        try {
            MarketsOverview overview = marketSyncService.map(MarketSyncService::getOverview).orElse(null);
            if (overview == null || overview.tw() == null) {
                return 0.0;
            }
            for (MarketIndex idx : overview.tw()) {
                if (idx != null && BENCHMARK_SYMBOL.equals(idx.symbol())) {
                    return idx.changePercent();
                }
            }
        } catch (Exception e) {
            log.debug("Could not resolve ^TWII changePercent: {}", e.toString());
        }
        return 0.0;
    }

    private EquityCurveResult buildEquityCurve(List<PositionItem> sorted) {
        Map<String, TreeMap<LocalDate, Double>> posCloses = new LinkedHashMap<>();
        TreeSet<LocalDate> allDates = new TreeSet<>();

        for (PositionItem p : sorted) {
            TreeMap<LocalDate, Double> series = toCloseMap(fetchDailyCandles(p.symbol()));
            posCloses.put(p.symbol(), series);
            allDates.addAll(series.keySet());
        }

        TreeMap<LocalDate, Double> twiiCloses = toCloseMap(fetchDailyCandles(BENCHMARK_SYMBOL));

        if (allDates.isEmpty()) {
            return new EquityCurveResult(
                    100.0,
                    new EquityCurveSection(
                            0.0,
                            "尚無足夠歷史日 K 資料可計算淨值曲線",
                            "待日 K 歷史資料補齊後，將自動顯示投組淨值走勢與高點回撤。",
                            0.0,
                            "尚無足夠歷史行情可與加權指數對照",
                            List.of()
                    )
            );
        }

        List<LocalDate> dateList = new ArrayList<>(allDates);
        if (dateList.size() > MAX_EQUITY_POINTS) {
            dateList = dateList.subList(dateList.size() - MAX_EQUITY_POINTS, dateList.size());
        }

        List<EquityPoint> points = new ArrayList<>(dateList.size());
        double basePortfolioValue = 0.0;
        double baseBenchClose = 0.0;
        double runningPeak = 0.0;

        // Track raw benchmark closes per point for accurate 1-month return calculation
        List<Double> benchClosesAligned = new ArrayList<>(dateList.size());

        for (LocalDate d : dateList) {
            double portfolioValue = 0.0;
            for (PositionItem p : sorted) {
                TreeMap<LocalDate, Double> series = posCloses.get(p.symbol());
                double close = closeOnOrBefore(series, d, p.currentPrice());
                portfolioValue += p.quantity() * close;
            }
            if (portfolioValue <= 0.0) {
                continue;
            }

            double benchClose = closeOnOrBefore(twiiCloses, d, 0.0);

            if (points.isEmpty()) {
                basePortfolioValue = portfolioValue;
                baseBenchClose = benchClose;
                runningPeak = portfolioValue;
            }
            if (portfolioValue > runningPeak) {
                runningPeak = portfolioValue;
            }

            double portReturn = basePortfolioValue > 0.0
                    ? round2(((portfolioValue - basePortfolioValue) / basePortfolioValue) * 100.0)
                    : 0.0;
            double benchReturn = (baseBenchClose > 0.0 && benchClose > 0.0)
                    ? round2(((benchClose - baseBenchClose) / baseBenchClose) * 100.0)
                    : 0.0;
            double drawdown = runningPeak > 0.0
                    ? round2(((portfolioValue - runningPeak) / runningPeak) * 100.0)
                    : 0.0;

            points.add(new EquityPoint(d.toString(), round2(portfolioValue), portReturn, benchReturn, drawdown));
            benchClosesAligned.add(benchClose);
        }

        if (points.isEmpty()) {
            return new EquityCurveResult(
                    100.0,
                    new EquityCurveSection(
                            0.0,
                            "尚無足夠歷史日 K 資料可計算淨值曲線",
                            "待日 K 歷史資料補齊後，將自動顯示投組淨值走勢與高點回撤。",
                            0.0,
                            "尚無足夠歷史行情可與加權指數對照",
                            List.of()
                    )
            );
        }

        EquityPoint latest = points.get(points.size() - 1);
        double currentDrawdown = latest.drawdownPercent();
        double peakRatioPercent = round2(Math.max(0.0, 100.0 + currentDrawdown));

        double vsBenchmark1m = 0.0;
        if (points.size() >= 2) {
            int idx1m = Math.max(0, points.size() - 1 - ONE_MONTH_TRADING_DAYS);
            double startPort = points.get(idx1m).portfolioValue();
            double endPort = latest.portfolioValue();
            double port1m = startPort > 0.0 ? ((endPort - startPort) / startPort) * 100.0 : 0.0;

            double startBench = benchClosesAligned.get(idx1m);
            double endBench = benchClosesAligned.get(benchClosesAligned.size() - 1);
            double bench1m = (startBench > 0.0 && endBench > 0.0)
                    ? ((endBench - startBench) / startBench) * 100.0
                    : 0.0;
            vsBenchmark1m = round2(port1m - bench1m);
        }

        String drawdownHeadline = currentDrawdown >= -0.5
                ? "資產淨值正處於近一年高點附近"
                : String.format(Locale.US, "目前距近一年高點回落 %.1f%%（高點維持率 %.1f%%）",
                        Math.abs(currentDrawdown), peakRatioPercent);

        String drawdownAdvice;
        if (currentDrawdown <= -15.0) {
            drawdownAdvice = "回檔幅度已逾 15%，建議檢視虧損較大的部位與倉位控管，避免情緒化攤平。";
        } else if (currentDrawdown <= -5.0) {
            drawdownAdvice = "屬於正常波段回檔區間，可持續追蹤核心持股基本面與支撐位。";
        } else {
            drawdownAdvice = "整體淨值回撤極小，資產曲線維持多頭創高節奏，依紀律持有即可。";
        }

        String vsBenchmarkHeadline;
        if (vsBenchmark1m >= 0.5) {
            vsBenchmarkHeadline = String.format(Locale.US, "近一個月投組跑贏加權指數 +%.1f%%", vsBenchmark1m);
        } else if (vsBenchmark1m <= -0.5) {
            vsBenchmarkHeadline = String.format(Locale.US, "近一個月投組落後加權指數 %.1f%%", vsBenchmark1m);
        } else {
            vsBenchmarkHeadline = "近一個月投組表現與加權指數大致持平";
        }

        return new EquityCurveResult(
                peakRatioPercent,
                new EquityCurveSection(
                        currentDrawdown,
                        drawdownHeadline,
                        drawdownAdvice,
                        vsBenchmark1m,
                        vsBenchmarkHeadline,
                        points
                )
        );
    }

    private PortfolioDividendsSection buildDividends(List<PositionItem> sorted, double totalMarketValue) {
        // month (1..12) -> (symbol -> contributor accumulator)
        Map<Integer, Map<String, ContributorAcc>> byMonth = new LinkedHashMap<>();
        for (int m = 1; m <= 12; m++) {
            byMonth.put(m, new LinkedHashMap<>());
        }

        List<DividendEventItem> events = new ArrayList<>();
        LocalDate startDate = LocalDate.now().minusMonths(18);

        for (PositionItem p : sorted) {
            List<DividendEvent> rawEvents = fetchCachedDividendEvents(p.symbol(), startDate);
            if (rawEvents.isEmpty()) {
                continue;
            }
            List<DividendEvent> latestYearEvents = filterLatest12MonthWindow(rawEvents);
            for (DividendEvent ev : latestYearEvents) {
                if (ev.cashDividend() <= 0.0 || ev.month() < 1 || ev.month() > 12) {
                    continue;
                }
                double estAmount = round2(ev.cashDividend() * p.quantity());
                if (estAmount <= 0.0) {
                    continue;
                }
                Map<String, ContributorAcc> monthMap = byMonth.get(ev.month());
                ContributorAcc acc = monthMap.computeIfAbsent(
                        p.symbol(), k -> new ContributorAcc(p.symbol(), p.name()));
                acc.amount += estAmount;

                events.add(new DividendEventItem(
                        p.symbol(),
                        p.name(),
                        ev.exDate(),
                        ev.cashDividend(),
                        estAmount
                ));
            }
        }

        List<MonthlyDividendBar> monthlyBars = new ArrayList<>(12);
        double totalAnnual = 0.0;
        for (int m = 1; m <= 12; m++) {
            List<MonthlyDividendContributor> contributors = byMonth.get(m).values().stream()
                    .map(acc -> new MonthlyDividendContributor(acc.symbol, acc.name, round2(acc.amount)))
                    .sorted(Comparator.comparingDouble(MonthlyDividendContributor::amount).reversed()
                            .thenComparing(MonthlyDividendContributor::symbol))
                    .toList();
            double monthTotal = round2(contributors.stream()
                    .mapToDouble(MonthlyDividendContributor::amount)
                    .sum());
            totalAnnual += monthTotal;
            monthlyBars.add(new MonthlyDividendBar(m, monthTotal, contributors));
        }

        events.sort(Comparator.comparing(DividendEventItem::exDate).reversed()
                .thenComparing(Comparator.comparingDouble(DividendEventItem::estimatedAmount).reversed()));

        double estimatedAnnualTotal = round2(totalAnnual);
        double monthlyAverage = round2(estimatedAnnualTotal / 12.0);
        double portfolioYieldPercent = totalMarketValue > 0.0
                ? round2((estimatedAnnualTotal / totalMarketValue) * 100.0)
                : 0.0;

        String headline = estimatedAnnualTotal > 0.0
                ? String.format(Locale.US, "預估年領現金股利約 %,.0f 元（月均 %,.0f 元，殖利率 %.2f%%）",
                        estimatedAnnualTotal, monthlyAverage, portfolioYieldPercent)
                : "目前持股近一年尚無現金股利紀錄，暫無法估算年度配息";

        return new PortfolioDividendsSection(
                estimatedAnnualTotal,
                monthlyAverage,
                portfolioYieldPercent,
                headline,
                monthlyBars,
                events
        );
    }

    private static List<DividendEvent> filterLatest12MonthWindow(List<DividendEvent> events) {
        YearMonth latestYm = null;
        for (DividendEvent ev : events) {
            if (ev.year() > 0 && ev.month() >= 1 && ev.month() <= 12) {
                YearMonth ym = YearMonth.of(ev.year(), ev.month());
                if (latestYm == null || ym.isAfter(latestYm)) {
                    latestYm = ym;
                }
            }
        }
        if (latestYm == null) {
            return List.of();
        }
        YearMonth windowStart = latestYm.minusMonths(11);
        List<DividendEvent> out = new ArrayList<>();
        for (DividendEvent ev : events) {
            if (ev.year() > 0 && ev.month() >= 1 && ev.month() <= 12) {
                YearMonth ym = YearMonth.of(ev.year(), ev.month());
                if (!ym.isBefore(windowStart)) {
                    out.add(ev);
                }
            }
        }
        return out;
    }

    private List<HoldingRevenueItem> buildRevenues(List<PositionItem> sorted) {
        List<HoldingRevenueItem> items = new ArrayList<>();

        for (PositionItem p : sorted) {
            if (isEtfPosition(p)) {
                continue;
            }
            FundamentalsResponse fund;
            try {
                fund = analyticsService.fundamentals(p.symbol());
            } catch (Exception e) {
                log.debug("Fundamentals unavailable for {}: {}", p.symbol(), e.toString());
                continue;
            }
            if (fund == null || fund.revenues() == null || fund.revenues().isEmpty()) {
                continue;
            }

            List<MonthlyRevenue> revs = fund.revenues();
            MonthlyRevenue latest = revs.get(revs.size() - 1);
            double revenueBillion = round2(latest.revenue() / 1e8);
            Double yoy = latest.yoyPercent();
            Double mom = latest.momPercent();

            int streak = 0;
            for (int i = revs.size() - 1; i >= 0; i--) {
                Double rYoy = revs.get(i).yoyPercent();
                if (rYoy != null && rYoy > 0.0) {
                    streak++;
                } else {
                    break;
                }
            }

            int startIdx = Math.max(0, revs.size() - 12);
            List<RevenueMonthBar> history12m = new ArrayList<>(revs.size() - startIdx);
            for (int i = startIdx; i < revs.size(); i++) {
                MonthlyRevenue r = revs.get(i);
                history12m.add(new RevenueMonthBar(
                        r.yearMonth(),
                        round2(r.revenue() / 1e8),
                        r.yoyPercent()
                ));
            }

            double holdingPnlPercent = round2(p.unrealizedPnlPercent());
            String advice = buildRevenueAdvice(yoy, streak, holdingPnlPercent);

            items.add(new HoldingRevenueItem(
                    p.symbol(),
                    p.name(),
                    latest.yearMonth(),
                    revenueBillion,
                    yoy,
                    mom,
                    streak,
                    holdingPnlPercent,
                    advice,
                    history12m
            ));
        }

        items.sort(Comparator.comparing(HoldingRevenueItem::yoyPercent,
                        Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(Comparator.comparingDouble(HoldingRevenueItem::revenueBillion).reversed())
                .thenComparing(HoldingRevenueItem::symbol));

        return items;
    }

    private boolean isEtfPosition(PositionItem p) {
        if (p.symbol() != null && p.symbol().startsWith("00")) {
            return true;
        }
        Stock stock = stockService != null ? stockService.find(p.symbol()).orElse(null) : null;
        return stock != null && "ETF".equalsIgnoreCase(stock.type());
    }

    private static String buildRevenueAdvice(Double yoy, int streak, double holdingPnlPercent) {
        if (yoy == null) {
            return "尚無去年同期營收可比對年增率，建議持續追蹤月營收趨勢。";
        }
        if (yoy >= 15.0 && holdingPnlPercent < 0.0) {
            return "營收年增強勁但股價尚未反映，基本面具支撐，可觀察籌碼與均線止穩訊號。";
        }
        if (yoy >= 15.0) {
            return String.format(Locale.US,
                    "營收年增 %.1f%% 且連 %d 個月成長，基本面動能強勁，順勢持有即可。",
                    yoy, Math.max(1, streak));
        }
        if (yoy > 0.0) {
            return "營收維持年增正成長，營運動能穩健，依原訂配置紀律追蹤即可。";
        }
        if (yoy <= -10.0 && holdingPnlPercent < 0.0) {
            return "營收年減且帳面虧損，基本面與股價同步轉弱，建議檢視減碼或停損條件。";
        }
        return "近期營收年減，建議持續追蹤下月營收與毛利率變化，留意基本面轉折。";
    }

    private List<HoldingNewsItem> buildNews(List<PositionItem> sorted, double totalMarketValue) {
        int count = Math.min(MAX_NEWS_POSITIONS, sorted.size());
        LocalDate startDate = LocalDate.now().minusDays(14);
        Set<String> seenTitles = new LinkedHashSet<>();
        List<HoldingNewsItem> merged = new ArrayList<>();

        for (int i = 0; i < count; i++) {
            PositionItem p = sorted.get(i);
            double weight = round2((p.marketValue() / totalMarketValue) * 100.0);
            double pnlPct = round2(p.unrealizedPnlPercent());
            List<StockNewsItem> stockNews = fetchCachedStockNews(p.symbol(), startDate);
            for (StockNewsItem item : stockNews) {
                if (item == null || item.title() == null || item.title().isBlank()) {
                    continue;
                }
                String normTitle = item.title().trim();
                if (!seenTitles.add(normTitle)) {
                    continue;
                }
                merged.add(new HoldingNewsItem(
                        p.symbol(),
                        p.name(),
                        weight,
                        pnlPct,
                        item.date(),
                        normTitle,
                        item.source(),
                        item.link()
                ));
            }
        }

        merged.sort(Comparator.comparing(HoldingNewsItem::date, Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(Comparator.comparingDouble(HoldingNewsItem::weightPercent).reversed()));

        return merged.size() > MAX_NEWS_ITEMS ? merged.subList(0, MAX_NEWS_ITEMS) : merged;
    }

    private List<String> buildReminders(TodayPulse todayPulse,
                                        List<HoldingRevenueItem> revenues,
                                        List<HoldingNewsItem> news,
                                        PortfolioDividendsSection dividends) {
        List<String> reminders = new ArrayList<>(3);

        // (a) Biggest today attribution
        if (todayPulse.attributions() != null && !todayPulse.attributions().isEmpty()) {
            AttributionItem top = todayPulse.attributions().get(0);
            if (top.todayPnl() >= 0.0) {
                reminders.add(String.format(Locale.US,
                        "今日最大推手：%s（%s）貢獻 %+,.0f 元（%+.2f%%），占總資產 %.1f%%。",
                        top.name(), top.symbol(), top.todayPnl(), top.changePercent(), top.weightPercent()));
            } else {
                reminders.add(String.format(Locale.US,
                        "今日最大拖累：%s（%s）影響 %,.0f 元（%.2f%%），占總資產 %.1f%%，建議留意盤中走勢。",
                        top.name(), top.symbol(), top.todayPnl(), top.changePercent(), top.weightPercent()));
            }
        }

        // (b) Top revenue grower
        if (revenues != null && !revenues.isEmpty()) {
            HoldingRevenueItem topRev = revenues.get(0);
            if (topRev.yoyPercent() != null) {
                reminders.add(String.format(Locale.US,
                        "基本面亮點：%s（%s）%s 營收 %.2f 億元，年增 %+.1f%%（連 %d 月成長）。",
                        topRev.name(), topRev.symbol(), topRev.latestMonth(),
                        topRev.revenueBillion(), topRev.yoyPercent(), topRev.growthStreakMonths()));
            } else {
                reminders.add(String.format(Locale.US,
                        "基本面追蹤：%s（%s）最新 %s 營收 %.2f 億元。",
                        topRev.name(), topRev.symbol(), topRev.latestMonth(), topRev.revenueBillion()));
            }
        }

        // (c) Latest holding news or dividend highlight
        if (news != null && !news.isEmpty()) {
            HoldingNewsItem latest = news.get(0);
            reminders.add(String.format(Locale.US,
                    "持股最新動態：%s（權重 %.1f%%）—「%s」。",
                    latest.name(), latest.weightPercent(), latest.title()));
        } else if (dividends != null && dividends.estimatedAnnualTotal() > 0.0) {
            reminders.add(String.format(Locale.US,
                    "股利現金流：預估年度現金股利約 %,.0f 元，平均每月進帳 %,.0f 元（殖利率 %.2f%%）。",
                    dividends.estimatedAnnualTotal(), dividends.monthlyAverage(), dividends.portfolioYieldPercent()));
        } else {
            reminders.add("建議定期檢視核心持股月營收與除息行事曆，掌握基本面與現金流節奏。");
        }

        return reminders;
    }

    private List<Candle> fetchDailyCandles(String symbol) {
        try {
            CandleResponse resp = candleService.candles(symbol, Interval.D1, DAILY_CANDLE_LIMIT, null);
            return resp != null && resp.candles() != null ? resp.candles() : List.of();
        } catch (Exception e) {
            log.debug("Daily candles unavailable for {}: {}", symbol, e.toString());
            return List.of();
        }
    }

    private List<StockNewsItem> fetchCachedStockNews(String symbol, LocalDate startDate) {
        String key = NEWS_KEY_PREFIX + symbol;
        List<StockNewsItem> cached = readCacheList(key, NEWS_LIST_TYPE);
        if (cached != null) {
            return cached;
        }
        List<StockNewsItem> fetched = finMindClient.fetchStockNews(symbol, startDate);
        if (fetched == null) {
            return List.of();
        }
        if (!fetched.isEmpty()) {
            writeCache(key, fetched, NEWS_CACHE_TTL);
        }
        return fetched;
    }

    private List<DividendEvent> fetchCachedDividendEvents(String symbol, LocalDate startDate) {
        String key = DIV_EVENTS_KEY_PREFIX + symbol;
        List<DividendEvent> cached = readCacheList(key, DIV_EVENT_LIST_TYPE);
        if (cached != null) {
            return cached;
        }
        List<DividendEvent> fetched = finMindClient.fetchDividendEvents(symbol, startDate);
        if (fetched == null) {
            return List.of();
        }
        if (!fetched.isEmpty()) {
            writeCache(key, fetched, DIV_EVENTS_CACHE_TTL);
        }
        return fetched;
    }

    private <T> List<T> readCacheList(String key, TypeReference<List<T>> typeRef) {
        if (redis == null) {
            return null;
        }
        try {
            String raw = redis.opsForValue().get(key);
            if (raw == null || raw.isBlank()) {
                return null;
            }
            return mapper.readValue(raw, typeRef);
        } catch (RuntimeException | JsonProcessingException e) {
            log.warn("Insights cache read failed for {}: {}", key, e.toString());
            return null;
        }
    }

    private void writeCache(String key, Object value, Duration ttl) {
        if (redis == null) {
            return;
        }
        try {
            String json = mapper.writeValueAsString(value);
            redis.opsForValue().set(key, json, ttl);
        } catch (RuntimeException | JsonProcessingException e) {
            log.warn("Insights cache write failed for {}: {}", key, e.toString());
        }
    }

    private static TreeMap<LocalDate, Double> toCloseMap(List<Candle> candles) {
        TreeMap<LocalDate, Double> map = new TreeMap<>();
        if (candles == null) {
            return map;
        }
        for (Candle c : candles) {
            if (c == null || c.timestamp() == null || c.close() <= 0.0) {
                continue;
            }
            LocalDate date = c.timestamp().atZone(ZoneOffset.UTC).toLocalDate();
            map.put(date, c.close());
        }
        return map;
    }

    private static double closeOnOrBefore(TreeMap<LocalDate, Double> series, LocalDate date, double fallback) {
        if (series == null || series.isEmpty()) {
            return fallback;
        }
        Map.Entry<LocalDate, Double> floor = series.floorEntry(date);
        if (floor != null) {
            return floor.getValue();
        }
        return series.firstEntry().getValue();
    }

    private static double round2(double v) {
        if (Double.isNaN(v) || Double.isInfinite(v)) {
            return 0.0;
        }
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    private record EquityCurveResult(double peakRatioPercent, EquityCurveSection section) {}

    private static final class ContributorAcc {
        final String symbol;
        final String name;
        double amount;

        ContributorAcc(String symbol, String name) {
            this.symbol = symbol;
            this.name = name;
        }
    }
}
