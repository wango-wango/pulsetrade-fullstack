package com.pulsetrade.service;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.CandleResponse;
import com.pulsetrade.model.Models.ConcentrationAnalysis;
import com.pulsetrade.model.Models.ConcentrationItem;
import com.pulsetrade.model.Models.EtfLookThroughAnalysis;
import com.pulsetrade.model.Models.LookThroughItem;
import com.pulsetrade.model.Models.PerformanceAnalysis;
import com.pulsetrade.model.Models.PerformanceRow;
import com.pulsetrade.model.Models.PortfolioHealthResponse;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.model.Models.PositionItem;
import com.pulsetrade.model.Models.PricePositionItem;
import com.pulsetrade.model.Models.PricePositionsAnalysis;
import com.pulsetrade.model.Models.QuadrantAnalysis;
import com.pulsetrade.model.Models.QuadrantPoint;
import com.pulsetrade.model.Models.StressScenario;
import com.pulsetrade.model.Models.StressTestAnalysis;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Computes the 6-card portfolio health &amp; guidance analysis (庫存健檢與指南)
 * for the user's real portfolio positions.
 */
@Service
public class PortfolioHealthService {
    private static final Logger log = LoggerFactory.getLogger(PortfolioHealthService.class);

    public static final double LARGE_THRESHOLD_PERCENT = 14.0;
    private static final int DAILY_CANDLE_LIMIT = 260;
    private static final int SPARKLINE_POINTS = 30;
    private static final String BENCHMARK_SYMBOL = "^TWII";
    private static final String TSMC_SYMBOL = "2330.TW";

    private static final Map<String, Double> TW50_WEIGHTS = Map.ofEntries(
            Map.entry("2330.TW", 55.0),
            Map.entry("2454.TW", 4.8),
            Map.entry("2317.TW", 4.5),
            Map.entry("2308.TW", 2.6),
            Map.entry("2382.TW", 2.2),
            Map.entry("2881.TW", 1.9),
            Map.entry("2882.TW", 1.6),
            Map.entry("3711.TW", 1.4),
            Map.entry("2891.TW", 1.3),
            Map.entry("2303.TW", 1.1)
    );

    private static final Map<String, Double> TW56_WEIGHTS = Map.ofEntries(
            Map.entry("2891.TW", 3.8),
            Map.entry("2303.TW", 3.7),
            Map.entry("2454.TW", 3.6),
            Map.entry("2603.TW", 3.5),
            Map.entry("2382.TW", 3.4),
            Map.entry("1303.TW", 3.2),
            Map.entry("2317.TW", 3.1),
            Map.entry("2308.TW", 2.8),
            Map.entry("2885.TW", 2.7),
            Map.entry("2886.TW", 2.6)
    );

    private static final Map<String, Map<String, Double>> ETF_CONSTITUENTS = Map.of(
            "0050.TW", TW50_WEIGHTS,
            "006208.TW", TW50_WEIGHTS,
            "0056.TW", TW56_WEIGHTS
    );

    private static final Map<String, String> CONSTITUENT_NAMES = Map.ofEntries(
            Map.entry("2330.TW", "台積電"),
            Map.entry("2454.TW", "聯發科"),
            Map.entry("2317.TW", "鴻海"),
            Map.entry("2308.TW", "台達電"),
            Map.entry("2382.TW", "廣達"),
            Map.entry("2881.TW", "富邦金"),
            Map.entry("2882.TW", "國泰金"),
            Map.entry("3711.TW", "日月光投控"),
            Map.entry("2891.TW", "中信金"),
            Map.entry("2303.TW", "聯電"),
            Map.entry("2603.TW", "長榮"),
            Map.entry("1303.TW", "南亞"),
            Map.entry("2885.TW", "元大金"),
            Map.entry("2886.TW", "兆豐金")
    );

    private static final Set<String> HIGH_BETA_TECH_SYMBOLS = Set.of(
            "2454.TW", "3037.TW", "3491.TWO", "2313.TW", "2327.TW", "2492.TW"
    );

    private final PositionService positionService;
    private final CandleService candleService;

    public PortfolioHealthService(PositionService positionService, CandleService candleService) {
        this.positionService = positionService;
        this.candleService = candleService;
    }

    public PortfolioHealthResponse analyze(boolean isAdmin) {
        return analyzeSummary(positionService.getPortfolio(isAdmin));
    }

    public PortfolioHealthResponse analyze(UUID userId, boolean isAdmin) {
        return analyzeSummary(positionService.getPortfolio(userId, isAdmin));
    }

    private PortfolioHealthResponse analyzeSummary(PortfolioSummary summary) {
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

        ConcentrationAnalysis concentration = buildConcentration(sorted, totalMarketValue);
        LookThroughResult lookThrough = buildEtfLookThrough(sorted, totalMarketValue);
        QuadrantAnalysis quadrant = buildQuadrant(sorted, totalMarketValue);
        StressTestAnalysis stressTest = buildStressTest(sorted, totalMarketValue, lookThrough.tsmcTotalValue(), lookThrough.tsmcTotalPercent());
        TechnicalResult technical = buildPricePositionsAndPerformance(sorted);

        return new PortfolioHealthResponse(
                asOf,
                round2(totalMarketValue),
                sorted.size(),
                concentration,
                lookThrough.analysis(),
                quadrant,
                stressTest,
                technical.pricePositions(),
                technical.performance()
        );
    }

    private PortfolioHealthResponse emptyResponse(Instant asOf) {
        String emptyMsg = "目前尚無庫存部位，新增交易後即可查看健檢分析。";
        return new PortfolioHealthResponse(
                asOf,
                0.0,
                0,
                new ConcentrationAnalysis(0.0, 0.0, List.of(), emptyMsg, ""),
                new EtfLookThroughAnalysis(emptyMsg, "", List.of()),
                new QuadrantAnalysis(LARGE_THRESHOLD_PERCENT, 0, 0.0, 0, emptyMsg, List.of()),
                new StressTestAnalysis(emptyMsg, 0.0, 0.0, 0.0, List.of()),
                new PricePositionsAnalysis(0, 0, emptyMsg, List.of()),
                new PerformanceAnalysis(emptyMsg, List.of())
        );
    }

    private ConcentrationAnalysis buildConcentration(List<PositionItem> sorted, double totalMarketValue) {
        int top3Count = Math.min(3, sorted.size());
        double top3Value = 0.0;
        for (int i = 0; i < top3Count; i++) {
            top3Value += sorted.get(i).marketValue();
        }
        double top3Percent = round2((top3Value / totalMarketValue) * 100.0);
        double restPercent = sorted.size() <= 3 ? 0.0 : Math.max(0.0, round2(100.0 - top3Percent));

        List<ConcentrationItem> topItems = new ArrayList<>();
        int displayCount = Math.min(5, sorted.size());
        double displayedValue = 0.0;
        for (int i = 0; i < displayCount; i++) {
            PositionItem p = sorted.get(i);
            displayedValue += p.marketValue();
            double weight = round2((p.marketValue() / totalMarketValue) * 100.0);
            topItems.add(new ConcentrationItem(p.symbol(), p.name(), weight, round2(p.marketValue())));
        }
        if (sorted.size() > 5) {
            int remaining = sorted.size() - 5;
            double otherValue = Math.max(0.0, totalMarketValue - displayedValue);
            double otherWeight = round2((otherValue / totalMarketValue) * 100.0);
            topItems.add(new ConcentrationItem("OTHER", "其餘 " + remaining + " 檔", otherWeight, round2(otherValue)));
        }

        String summaryText;
        if (sorted.size() <= 3) {
            summaryText = String.format(Locale.US, "目前共持有 %d 檔，全部集中在這 %d 檔中（100.0%%）", sorted.size(), sorted.size());
        } else {
            summaryText = String.format(Locale.US, "前 3 檔就占 %.1f%%，其餘 %d 檔合起來才 %.1f%%",
                    top3Percent, sorted.size() - 3, restPercent);
        }

        String advice;
        if (top3Percent >= 70.0) {
            advice = "資金高度集中在前三大部位，漲跌幾乎由核心持股決定；單一標的波動對總資產影響顯著，建議定期檢視核心持股基本面與停利/停損紀律。";
        } else if (top3Percent >= 50.0) {
            advice = "前三大持股占比偏高，屬於核心集中配置；若核心標的基本面穩健可續抱，但加碼前建議先確認單檔上限。";
        } else {
            advice = "持股權重分布相對均衡，單一標的大幅波動對整體資產的衝擊較可控。";
        }

        return new ConcentrationAnalysis(top3Percent, restPercent, topItems, summaryText, advice);
    }

    private LookThroughResult buildEtfLookThrough(List<PositionItem> sorted, double totalMarketValue) {
        Map<String, ExposureAcc> map = new LinkedHashMap<>();

        for (PositionItem pos : sorted) {
            Map<String, Double> constituents = ETF_CONSTITUENTS.get(pos.symbol());
            if (constituents != null) {
                for (Map.Entry<String, Double> c : constituents.entrySet()) {
                    String sym = c.getKey();
                    double weightPct = c.getValue();
                    double value = pos.marketValue() * (weightPct / 100.0);
                    ExposureAcc acc = map.computeIfAbsent(sym,
                            k -> new ExposureAcc(k, CONSTITUENT_NAMES.getOrDefault(k, k)));
                    acc.etfValue += value;
                    acc.etfSources.add(pos.symbol());
                }
            } else {
                ExposureAcc acc = map.computeIfAbsent(pos.symbol(), k -> new ExposureAcc(k, pos.name()));
                acc.name = pos.name();
                acc.directValue += pos.marketValue();
            }
        }

        List<LookThroughItem> allItems = map.values().stream()
                .map(acc -> {
                    double directPct = round2((acc.directValue / totalMarketValue) * 100.0);
                    double etfPct = round2((acc.etfValue / totalMarketValue) * 100.0);
                    double totalPct = round2(((acc.directValue + acc.etfValue) / totalMarketValue) * 100.0);
                    return new LookThroughItem(
                            acc.symbol,
                            acc.name,
                            directPct,
                            etfPct,
                            totalPct,
                            List.copyOf(acc.etfSources)
                    );
                })
                .sorted(Comparator.comparingDouble(LookThroughItem::totalPercent).reversed()
                        .thenComparing(LookThroughItem::symbol))
                .toList();

        List<LookThroughItem> top8 = allItems.size() > 8 ? allItems.subList(0, 8) : allItems;

        ExposureAcc tsmcAcc = map.get(TSMC_SYMBOL);
        double tsmcTotalValue = tsmcAcc != null ? (tsmcAcc.directValue + tsmcAcc.etfValue) : 0.0;
        double tsmcTotalPct = tsmcAcc != null ? round2((tsmcTotalValue / totalMarketValue) * 100.0) : 0.0;
        LookThroughItem tsmcItem = allItems.stream()
                .filter(i -> TSMC_SYMBOL.equals(i.symbol()))
                .findFirst()
                .orElse(null);

        String headline;
        String advice;
        if (tsmcItem != null && tsmcItem.totalPercent() > 0.0) {
            headline = String.format(Locale.US, "看透 ETF 後，台積電實際占你 %.1f%%", tsmcItem.totalPercent());
            if (tsmcItem.directPercent() > 0.0 && tsmcItem.etfPercent() > 0.0) {
                advice = String.format(Locale.US,
                        "直接持有台積電 %.1f%%，加上透過 ETF 間接持有 %.1f%%，合計達 %.1f%%；若想分散風險，再買入市值型 ETF 其實仍會增加台積電權重。",
                        tsmcItem.directPercent(), tsmcItem.etfPercent(), tsmcItem.totalPercent());
            } else if (tsmcItem.etfPercent() > 0.0) {
                advice = String.format(Locale.US,
                        "雖然沒有直接持有台積電，但透過 ETF 穿透後實際曝險已達 %.1f%%，大盤走勢仍高度連動權值股。",
                        tsmcItem.etfPercent());
            } else {
                advice = String.format(Locale.US,
                        "目前台積電皆為直接持股（%.1f%%），未透過 ETF 額外疊加權重。",
                        tsmcItem.directPercent());
            }
        } else if (!top8.isEmpty()) {
            LookThroughItem top = top8.get(0);
            headline = String.format(Locale.US, "看透 ETF 後，%s實際占你 %.1f%%", top.name(), top.totalPercent());
            if (top.totalPercent() >= 25.0) {
                advice = String.format(Locale.US,
                        "單一標的 %s 穿透後占比達 %.1f%%，建議留意單一公司集中風險。",
                        top.name(), top.totalPercent());
            } else {
                advice = "目前未見透過 ETF 造成的高度重疊持股，各單一公司實際曝險相對分散。";
            }
        } else {
            headline = "目前無可穿透的成分股曝險";
            advice = "";
        }

        return new LookThroughResult(
                new EtfLookThroughAnalysis(headline, advice, top8),
                tsmcTotalValue,
                tsmcTotalPct
        );
    }

    private QuadrantAnalysis buildQuadrant(List<PositionItem> sorted, double totalMarketValue) {
        List<QuadrantPoint> points = new ArrayList<>(sorted.size());
        int largeWinningCount = 0;
        double largeWinningAssetPercent = 0.0;
        int dangerCount = 0;

        for (PositionItem pos : sorted) {
            double weight = round2((pos.marketValue() / totalMarketValue) * 100.0);
            double pnlPct = round2(pos.unrealizedPnlPercent());
            double pnlAmt = round2(pos.unrealizedPnl());
            boolean isLarge = weight >= LARGE_THRESHOLD_PERCENT;
            boolean isWin = pnlAmt >= 0.0;

            String quadrant;
            if (isLarge && isWin) {
                quadrant = "LARGE_WIN";
                largeWinningCount++;
                largeWinningAssetPercent += weight;
            } else if (isLarge) {
                quadrant = "LARGE_LOSS";
                dangerCount++;
            } else if (isWin) {
                quadrant = "SMALL_WIN";
            } else {
                quadrant = "SMALL_LOSS";
            }

            points.add(new QuadrantPoint(pos.symbol(), pos.name(), weight, pnlPct, pnlAmt, quadrant));
        }

        double roundedLargeWinPct = round2(largeWinningAssetPercent);
        String headline;
        if (dangerCount > 0) {
            headline = String.format(Locale.US,
                    "注意！有 %d 檔重倉股落在「大部位虧損」危險區，建議優先檢視停損或減碼條件",
                    dangerCount);
        } else if (largeWinningCount > 0) {
            headline = String.format(Locale.US,
                    "主力健康：%d 檔重倉股全數獲利，合計撐起 %.1f%% 資產，無重倉套牢",
                    largeWinningCount, roundedLargeWinPct);
        } else {
            headline = "目前沒有單檔超過 14% 的重倉部位，各檔權重平均分散";
        }

        return new QuadrantAnalysis(
                LARGE_THRESHOLD_PERCENT,
                largeWinningCount,
                roundedLargeWinPct,
                dangerCount,
                headline,
                points
        );
    }

    private StressTestAnalysis buildStressTest(List<PositionItem> sorted,
                                               double totalMarketValue,
                                               double tsmcTotalValue,
                                               double tsmcTotalPercent) {
        double weightedBeta = 0.0;
        for (PositionItem pos : sorted) {
            double weight = pos.marketValue() / totalMarketValue;
            weightedBeta += weight * estimateBeta(pos.symbol());
        }
        double portfolioBeta = round2(weightedBeta);

        double drop5Pct = round2(-5.0 * weightedBeta);
        double drop5Impact = round2(totalMarketValue * (drop5Pct / 100.0));

        double drop10Pct = round2(-10.0 * weightedBeta);
        double drop10Impact = round2(totalMarketValue * (drop10Pct / 100.0));

        double tsmcDrop5Impact = round2(tsmcTotalValue * -0.05);
        double tsmcDrop5Pct = round2((tsmcDrop5Impact / totalMarketValue) * 100.0);

        List<StressScenario> scenarios = List.of(
                new StressScenario("台股大盤跌 5%", "模擬大盤短線急殺", drop5Impact, drop5Pct),
                new StressScenario("台股大盤跌 10%", "模擬波段修正行情", drop10Impact, drop10Pct),
                new StressScenario(
                        "台積電單日 -5%（含 ETF 穿透）",
                        String.format(Locale.US, "台積電實際曝險 %.1f%%", tsmcTotalPercent),
                        tsmcDrop5Impact,
                        tsmcDrop5Pct
                )
        );

        double absDrop5 = Math.abs(drop5Impact);
        String headline = absDrop5 >= 10_000.0
                ? String.format(Locale.US, "如果台股明天跌 5%%，你大約少 %.2f 萬", absDrop5 / 10_000.0)
                : String.format(Locale.US, "如果台股明天跌 5%%，你大約少 %,.0f 元", absDrop5);

        return new StressTestAnalysis(headline, drop5Impact, drop10Impact, portfolioBeta, scenarios);
    }

    private TechnicalResult buildPricePositionsAndPerformance(List<PositionItem> sorted) {
        List<PricePositionItem> priceItems = new ArrayList<>(sorted.size());
        List<PerformanceRow> perfRows = new ArrayList<>(sorted.size() + 1);

        int pullbackCount = 0;
        int belowMa20Count = 0;

        // Fetch benchmark (^TWII) candles for performance comparison
        List<Candle> twiiCandles = fetchDailyCandles(BENCHMARK_SYMBOL);
        Double twiiMonth1 = null;
        if (!twiiCandles.isEmpty()) {
            double twiiRef = twiiCandles.get(twiiCandles.size() - 1).close();
            Double twiiWeek1 = periodReturn(twiiCandles, twiiRef, 5);
            twiiMonth1 = periodReturn(twiiCandles, twiiRef, 20);
            Double twiiQuarter1 = periodReturn(twiiCandles, twiiRef, 60);
            perfRows.add(new PerformanceRow(BENCHMARK_SYMBOL, "加權指數（基準）", true, twiiWeek1, twiiMonth1, twiiQuarter1));
        }

        int beatBenchmarkCount = 0;
        int positiveMonthCount = 0;
        int comparableMonthCount = 0;

        for (PositionItem pos : sorted) {
            List<Candle> candles = fetchDailyCandles(pos.symbol());
            double price = pos.currentPrice();
            if (price <= 0.0 && !candles.isEmpty()) {
                price = candles.get(candles.size() - 1).close();
            }

            if (candles.isEmpty()) {
                priceItems.add(new PricePositionItem(
                        pos.symbol(),
                        pos.name(),
                        round2(price),
                        round2(pos.todayPnlPercent()),
                        0.0,
                        false,
                        false,
                        0.0,
                        List.of(),
                        "尚無足夠歷史日 K 資料，暫無法計算均線與年高回落幅度。",
                        List.of()
                ));
                perfRows.add(new PerformanceRow(pos.symbol(), pos.name(), false, null, null, null));
                continue;
            }

            double maxHigh = candles.stream().mapToDouble(Candle::high).max().orElse(price);
            double high52w = Math.max(maxHigh, price);
            double drawdown = high52w > 0.0 ? round2(((price - high52w) / high52w) * 100.0) : 0.0;

            boolean belowMa20 = false;
            if (candles.size() >= 20) {
                double ma20 = averageLastCloses(candles, 20);
                belowMa20 = price < ma20;
            }

            boolean belowMa60 = false;
            if (candles.size() >= 60) {
                double ma60 = averageLastCloses(candles, 60);
                belowMa60 = price < ma60;
            }

            Double week1 = periodReturn(candles, price, 5);
            Double month1 = periodReturn(candles, price, 20);
            Double quarter1 = periodReturn(candles, price, 60);
            double monthChange = month1 != null ? month1 : 0.0;

            if (month1 != null) {
                comparableMonthCount++;
                if (month1 > 0.0) {
                    positiveMonthCount++;
                }
                if (twiiMonth1 != null && month1 > twiiMonth1) {
                    beatBenchmarkCount++;
                }
            }

            List<String> tags = new ArrayList<>();
            if (drawdown >= -2.0) {
                tags.add("創高");
            }
            if (drawdown <= -15.0) {
                tags.add("回落");
                pullbackCount++;
            }
            if (belowMa20) {
                tags.add("破線");
                belowMa20Count++;
            }
            if (!belowMa20 && month1 != null && month1 > 5.0) {
                tags.add("強勢");
            }

            String advice = buildPositionAdvice(drawdown, belowMa20, belowMa60, monthChange);

            int sparkStart = Math.max(0, candles.size() - SPARKLINE_POINTS);
            List<Double> sparkline = new ArrayList<>(candles.size() - sparkStart);
            for (int i = sparkStart; i < candles.size(); i++) {
                sparkline.add(round2(candles.get(i).close()));
            }

            priceItems.add(new PricePositionItem(
                    pos.symbol(),
                    pos.name(),
                    round2(price),
                    round2(pos.todayPnlPercent()),
                    drawdown,
                    belowMa20,
                    belowMa60,
                    round2(monthChange),
                    tags,
                    advice,
                    sparkline
            ));

            perfRows.add(new PerformanceRow(pos.symbol(), pos.name(), false, week1, month1, quarter1));
        }

        String priceHeadline;
        if (pullbackCount > 0 || belowMa20Count > 0) {
            priceHeadline = String.format(Locale.US,
                    "共有 %d 檔自一年高點回落逾 15%%、%d 檔跌破 20 日線，建議留意弱勢部位",
                    pullbackCount, belowMa20Count);
        } else {
            priceHeadline = "全部持股皆守穩 20 日線且未出現深度回落，技術面整體偏強";
        }

        String perfHeadline;
        if (comparableMonthCount > 0 && twiiMonth1 != null) {
            perfHeadline = String.format(Locale.US,
                    "近一個月有 %d/%d 檔持股跑贏加權指數（%+.1f%%）",
                    beatBenchmarkCount, comparableMonthCount, twiiMonth1);
        } else if (comparableMonthCount > 0) {
            perfHeadline = String.format(Locale.US,
                    "近一個月有 %d/%d 檔持股呈現正報酬",
                    positiveMonthCount, comparableMonthCount);
        } else {
            perfHeadline = "尚無足夠歷史行情可比較多週期績效";
        }

        return new TechnicalResult(
                new PricePositionsAnalysis(pullbackCount, belowMa20Count, priceHeadline, priceItems),
                new PerformanceAnalysis(perfHeadline, perfRows)
        );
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

    private static double averageLastCloses(List<Candle> candles, int period) {
        int n = candles.size();
        int start = Math.max(0, n - period);
        double sum = 0.0;
        for (int i = start; i < n; i++) {
            sum += candles.get(i).close();
        }
        return sum / (n - start);
    }

    private static Double periodReturn(List<Candle> candles, double refPrice, int tradingDaysAgo) {
        int n = candles.size();
        if (n < tradingDaysAgo) {
            return null;
        }
        int baseIdx = Math.max(0, n - 1 - tradingDaysAgo);
        double baseClose = candles.get(baseIdx).close();
        if (baseClose <= 0.0) {
            return null;
        }
        return round2(((refPrice - baseClose) / baseClose) * 100.0);
    }

    private static String buildPositionAdvice(double drawdown, boolean belowMa20, boolean belowMa60, double monthChange) {
        double absDrawdown = Math.abs(drawdown);
        double absMonth = Math.abs(monthChange);
        String monthDir = monthChange < 0.0 ? "跌" : "漲";

        if (drawdown <= -15.0 && belowMa20 && belowMa60) {
            return String.format(Locale.US,
                    "離一年高點還差 %.1f%%、跌破 20、60 日線，走勢偏弱；近一個月%s %.1f%%，別急著攤平。",
                    absDrawdown, monthDir, absMonth);
        }
        if (belowMa20 && belowMa60) {
            return String.format(Locale.US,
                    "跌破 20、60 日線，短中期轉弱；近一個月%s %.1f%%，建議觀察止穩訊號再動作。",
                    monthDir, absMonth);
        }
        if (belowMa20) {
            return String.format(Locale.US,
                    "股價跌破 20 日線，短線動能轉弱；離一年高點差 %.1f%%，先觀察月線能否站回。",
                    absDrawdown);
        }
        if (drawdown <= -15.0) {
            return String.format(Locale.US,
                    "雖站上 20 日線，但離一年高點仍差 %.1f%%，反彈過程留意前波套牢壓力。",
                    absDrawdown);
        }
        if (drawdown >= -2.0) {
            return String.format(Locale.US,
                    "接近一年新高且守穩均線，近一個月%s %.1f%%，趨勢偏多可設移動停利續抱。",
                    monthDir, absMonth);
        }
        if (monthChange > 5.0) {
            return String.format(Locale.US,
                    "站穩均線且近一個月漲 %.1f%%，多頭動能佳，順勢持有即可。",
                    monthChange);
        }
        return "股價維持在 20 日線之上，位置中性穩健，依原訂配置紀律觀察即可。";
    }

    static double estimateBeta(String symbol) {
        if (symbol == null) {
            return 1.05;
        }
        return switch (symbol) {
            case "0050.TW", "006208.TW" -> 1.0;
            case "0056.TW" -> 0.82;
            case "2330.TW" -> 1.15;
            default -> HIGH_BETA_TECH_SYMBOLS.contains(symbol) ? 1.25 : 1.05;
        };
    }

    private static double round2(double v) {
        if (Double.isNaN(v) || Double.isInfinite(v)) {
            return 0.0;
        }
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    private static final class ExposureAcc {
        final String symbol;
        String name;
        double directValue;
        double etfValue;
        final Set<String> etfSources = new LinkedHashSet<>();

        ExposureAcc(String symbol, String name) {
            this.symbol = symbol;
            this.name = name;
        }
    }

    private record LookThroughResult(EtfLookThroughAnalysis analysis, double tsmcTotalValue, double tsmcTotalPercent) {}

    private record TechnicalResult(PricePositionsAnalysis pricePositions, PerformanceAnalysis performance) {}
}
