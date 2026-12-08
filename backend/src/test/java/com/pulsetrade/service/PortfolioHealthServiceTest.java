package com.pulsetrade.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.CandleResponse;
import com.pulsetrade.model.Models.ConcentrationItem;
import com.pulsetrade.model.Models.LookThroughItem;
import com.pulsetrade.model.Models.PerformanceRow;
import com.pulsetrade.model.Models.PortfolioHealthResponse;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.model.Models.PositionItem;
import com.pulsetrade.model.Models.PricePositionItem;
import com.pulsetrade.model.Models.QuadrantPoint;
import com.pulsetrade.model.Models.StressScenario;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class PortfolioHealthServiceTest {
    private PositionService positionService;
    private CandleService candleService;
    private PortfolioHealthService service;

    @BeforeEach
    void setUp() {
        positionService = mock(PositionService.class);
        candleService = mock(CandleService.class);
        service = new PortfolioHealthService(positionService, candleService);
    }

    @Test
    void returnsCleanEmptyResponseWhenPortfolioHasNoPositions() {
        PortfolioSummary empty = new PortfolioSummary(
                Instant.parse("2026-04-01T00:00:00Z"),
                0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
                0, 0.0, 0, 0.0, List.of()
        );
        when(positionService.getPortfolio(false)).thenReturn(empty);

        PortfolioHealthResponse res = service.analyze(false);

        assertThat(res.positionCount()).isZero();
        assertThat(res.totalMarketValue()).isZero();
        assertThat(res.concentration().top3Percent()).isZero();
        assertThat(res.concentration().topItems()).isEmpty();
        assertThat(res.etfLookThrough().exposures()).isEmpty();
        assertThat(res.quadrant().points()).isEmpty();
        assertThat(res.stressTest().scenarios()).isEmpty();
        assertThat(res.pricePositions().items()).isEmpty();
        assertThat(res.performance().rows()).isEmpty();
    }

    @Test
    void computesConcentrationTop3AndOtherBucketForMoreThanFivePositions() {
        // Total = 1,000,000: top3 = 400k + 250k + 150k = 800k (80%), rest 4 = 200k (20%)
        List<PositionItem> positions = List.of(
                pos("2330.TW", "台積電", 400_000, 50_000, 14.29, 1000.0),
                pos("0050.TW", "元大台灣50", 250_000, 20_000, 8.70, 190.0),
                pos("2454.TW", "聯發科", 150_000, -10_000, -6.25, 1200.0),
                pos("2317.TW", "鴻海", 80_000, 5_000, 6.67, 180.0),
                pos("2308.TW", "台達電", 60_000, 3_000, 5.26, 380.0),
                pos("2881.TW", "富邦金", 40_000, 2_000, 5.26, 90.0),
                pos("2882.TW", "國泰金", 20_000, -1_000, -4.76, 65.0)
        );
        stubPortfolio(1_000_000, positions);
        when(candleService.candles(any(), eq(Interval.D1), anyInt(), any())).thenReturn(emptyCandles());

        PortfolioHealthResponse res = service.analyze(true);

        assertThat(res.positionCount()).isEqualTo(7);
        assertThat(res.concentration().top3Percent()).isCloseTo(80.0, within(0.01));
        assertThat(res.concentration().restPercent()).isCloseTo(20.0, within(0.01));
        assertThat(res.concentration().summary()).contains("80.0%").contains("4 檔").contains("20.0%");
        assertThat(res.concentration().topItems()).hasSize(6); // top 5 + "其餘 2 檔"
        ConcentrationItem other = res.concentration().topItems().get(5);
        assertThat(other.symbol()).isEqualTo("OTHER");
        assertThat(other.name()).isEqualTo("其餘 2 檔");
        assertThat(other.weightPercent()).isCloseTo(6.0, within(0.01));
        assertThat(other.marketValue()).isCloseTo(60_000.0, within(0.01));
    }

    @Test
    void computesEtfLookThroughCombiningDirectTsmcAnd0050And006208() {
        // Total = 1,000,000:
        // 2330.TW direct = 300,000 (30%)
        // 0050.TW = 400,000 -> TSMC 55% = 220,000 (22%)
        // 006208.TW = 200,000 -> TSMC 55% = 110,000 (11%)
        // 2317.TW direct = 100,000 (10%) + 4.5% of 600k = 27,000 (2.7%) -> 12.7%
        // Total TSMC = 30% + 33% = 63%
        List<PositionItem> positions = List.of(
                pos("0050.TW", "元大台灣50", 400_000, 40_000, 11.11, 200.0),
                pos("2330.TW", "台積電", 300_000, 50_000, 20.0, 1000.0),
                pos("006208.TW", "富邦台50", 200_000, 15_000, 8.11, 110.0),
                pos("2317.TW", "鴻海", 100_000, 10_000, 11.11, 200.0)
        );
        stubPortfolio(1_000_000, positions);
        when(candleService.candles(any(), eq(Interval.D1), anyInt(), any())).thenReturn(emptyCandles());

        PortfolioHealthResponse res = service.analyze(true);

        LookThroughItem tsmc = res.etfLookThrough().exposures().get(0);
        assertThat(tsmc.symbol()).isEqualTo("2330.TW");
        assertThat(tsmc.name()).isEqualTo("台積電");
        assertThat(tsmc.directPercent()).isCloseTo(30.0, within(0.01));
        assertThat(tsmc.etfPercent()).isCloseTo(33.0, within(0.01));
        assertThat(tsmc.totalPercent()).isCloseTo(63.0, within(0.01));
        assertThat(tsmc.etfSources()).containsExactlyInAnyOrder("0050.TW", "006208.TW");
        assertThat(res.etfLookThrough().headline()).contains("台積電").contains("63.0%");

        // Stress test 3rd scenario uses TSMC look-through (630,000 * -5% = -31,500; -3.15%)
        StressScenario tsmcScenario = res.stressTest().scenarios().get(2);
        assertThat(tsmcScenario.label()).contains("台積電單日 -5%");
        assertThat(tsmcScenario.impactAmount()).isCloseTo(-31_500.0, within(0.01));
        assertThat(tsmcScenario.impactPercent()).isCloseTo(-3.15, within(0.01));
    }

    @Test
    void classifiesQuadrantsAndDetectsLargeLossDangerZoneAndStressTest() {
        // Total = 1,000,000:
        // 2330.TW: 50% weight, +100k -> LARGE_WIN (beta 1.15)
        // 3037.TW: 25% weight, -50k  -> LARGE_LOSS (dangerCount = 1, beta 1.25)
        // 0056.TW: 15% weight, +10k  -> LARGE_WIN (beta 0.82)
        // 2881.TW: 10% weight, -5k   -> SMALL_LOSS (beta 1.05)
        // Portfolio beta = 0.50*1.15 + 0.25*1.25 + 0.15*0.82 + 0.10*1.05 = 0.575 + 0.3125 + 0.123 + 0.105 = 1.1155
        List<PositionItem> positions = List.of(
                pos("2330.TW", "台積電", 500_000, 100_000, 25.0, 1000.0),
                pos("3037.TW", "欣興", 250_000, -50_000, -16.67, 150.0),
                pos("0056.TW", "元大高股息", 150_000, 10_000, 7.14, 38.0),
                pos("2881.TW", "富邦金", 100_000, -5_000, -4.76, 90.0)
        );
        stubPortfolio(1_000_000, positions);
        when(candleService.candles(any(), eq(Interval.D1), anyInt(), any())).thenReturn(emptyCandles());

        PortfolioHealthResponse res = service.analyze(false);

        assertThat(res.quadrant().largeThresholdPercent()).isEqualTo(14.0);
        assertThat(res.quadrant().largeWinningCount()).isEqualTo(2);
        assertThat(res.quadrant().largeWinningAssetPercent()).isCloseTo(65.0, within(0.01));
        assertThat(res.quadrant().dangerCount()).isEqualTo(1);
        assertThat(res.quadrant().headline()).contains("1 檔重倉股");

        assertThat(res.quadrant().points())
                .extracting(QuadrantPoint::symbol, QuadrantPoint::quadrant)
                .containsExactly(
                        org.assertj.core.groups.Tuple.tuple("2330.TW", "LARGE_WIN"),
                        org.assertj.core.groups.Tuple.tuple("3037.TW", "LARGE_LOSS"),
                        org.assertj.core.groups.Tuple.tuple("0056.TW", "LARGE_WIN"),
                        org.assertj.core.groups.Tuple.tuple("2881.TW", "SMALL_LOSS")
                );

        // Stress test
        assertThat(res.stressTest().portfolioBeta()).isCloseTo(1.12, within(0.01));
        assertThat(res.stressTest().twDrop5Impact()).isCloseTo(-55_800.0, within(200.0));
        assertThat(res.stressTest().twDrop10Impact()).isCloseTo(-111_600.0, within(300.0));
        assertThat(res.stressTest().headline()).contains("如果台股明天跌 5%");
    }

    @Test
    void detectsDrawdownMa20Ma60AlertsAndComputesPerformanceWithTwiiBenchmark() {
        // Weak stock (3037.TW): 52w high = 200, last 60 closes ~ 180, last 20 closes ~ 170, current price = 150
        // Drawdown = (150 - 200) / 200 = -25% (回落), below MA20 & MA60 (破線)
        // Strong stock (2330.TW): 52w high = 1000, rising steadily from 800 -> 1000, current price = 995
        // Drawdown = -0.5% (創高), above MA20 & MA60, month1 > 5% (強勢)
        List<PositionItem> positions = List.of(
                pos("2330.TW", "台積電", 600_000, 120_000, 25.0, 995.0),
                pos("3037.TW", "欣興", 400_000, -80_000, -16.67, 150.0)
        );
        stubPortfolio(1_000_000, positions);

        List<Candle> strongCandles = buildCandles(70, i -> 800.0 + (i * 200.0 / 69.0), 1000.0);
        List<Candle> weakCandles = buildCandles(70, i -> i < 50 ? 185.0 : 170.0, 200.0);
        List<Candle> twiiCandles = buildCandles(70, i -> 20_000.0 + i * 20.0, 21_500.0);

        when(candleService.candles("2330.TW", Interval.D1, 260, null))
                .thenReturn(new CandleResponse("2330.TW", "1d", strongCandles.size(), strongCandles));
        when(candleService.candles("3037.TW", Interval.D1, 260, null))
                .thenReturn(new CandleResponse("3037.TW", "1d", weakCandles.size(), weakCandles));
        when(candleService.candles("^TWII", Interval.D1, 260, null))
                .thenReturn(new CandleResponse("^TWII", "1d", twiiCandles.size(), twiiCandles));

        PortfolioHealthResponse res = service.analyze(true);

        assertThat(res.pricePositions().pullbackCount()).isEqualTo(1);
        assertThat(res.pricePositions().belowMa20Count()).isEqualTo(1);

        PricePositionItem strong = res.pricePositions().items().get(0);
        assertThat(strong.symbol()).isEqualTo("2330.TW");
        assertThat(strong.drawdownFrom52wHighPercent()).isCloseTo(-0.5, within(0.1));
        assertThat(strong.belowMa20()).isFalse();
        assertThat(strong.belowMa60()).isFalse();
        assertThat(strong.tags()).contains("創高", "強勢");
        assertThat(strong.sparkline()).hasSize(30);

        PricePositionItem weak = res.pricePositions().items().get(1);
        assertThat(weak.symbol()).isEqualTo("3037.TW");
        assertThat(weak.drawdownFrom52wHighPercent()).isCloseTo(-25.0, within(0.1));
        assertThat(weak.belowMa20()).isTrue();
        assertThat(weak.belowMa60()).isTrue();
        assertThat(weak.tags()).contains("回落", "破線");
        assertThat(weak.advice()).contains("跌破 20、60 日線");

        // Performance includes ^TWII benchmark row + 2 positions
        assertThat(res.performance().rows()).hasSize(3);
        PerformanceRow benchmark = res.performance().rows().get(0);
        assertThat(benchmark.symbol()).isEqualTo("^TWII");
        assertThat(benchmark.isBenchmark()).isTrue();
        assertThat(benchmark.week1()).isNotNull();
        assertThat(benchmark.month1()).isNotNull();
        assertThat(benchmark.quarter1()).isNotNull();
        assertThat(res.performance().headline()).contains("1/2 檔持股跑贏加權指數");
    }

    @Test
    void handlesCandleServiceExceptionsGracefully() {
        List<PositionItem> positions = List.of(
                pos("2330.TW", "台積電", 500_000, 50_000, 11.11, 1000.0)
        );
        stubPortfolio(500_000, positions);
        when(candleService.candles(any(), eq(Interval.D1), anyInt(), any()))
                .thenThrow(new RuntimeException("DB unavailable"));

        PortfolioHealthResponse res = service.analyze(false);

        assertThat(res.pricePositions().items()).hasSize(1);
        assertThat(res.pricePositions().items().get(0).sparkline()).isEmpty();
        assertThat(res.performance().rows()).hasSize(1);
        assertThat(res.performance().rows().get(0).month1()).isNull();
    }

    private void stubPortfolio(double totalMarketValue, List<PositionItem> positions) {
        PortfolioSummary summary = new PortfolioSummary(
                Instant.parse("2026-04-01T00:00:00Z"),
                totalMarketValue, totalMarketValue * 0.9,
                0.0, 0.0, 0.0, 0.0, 0.0,
                0, 0.0, 0, 0.0, positions
        );
        when(positionService.getPortfolio(anyBoolean())).thenReturn(summary);
    }

    private static PositionItem pos(String symbol, String name, double marketValue,
                                    double unrealizedPnl, double unrealizedPnlPct, double currentPrice) {
        return new PositionItem(
                symbol, name, "TWSE", "TWD", 1000L,
                currentPrice, currentPrice, currentPrice,
                marketValue, marketValue - unrealizedPnl,
                0.0, 0.0, unrealizedPnl, unrealizedPnlPct, 0.0
        );
    }

    private static CandleResponse emptyCandles() {
        return new CandleResponse("", "1d", 0, List.of());
    }

    private static List<Candle> buildCandles(int count, java.util.function.IntToDoubleFunction closeFn, double peakHigh) {
        List<Candle> list = new ArrayList<>(count);
        Instant start = Instant.parse("2026-01-01T00:00:00Z");
        for (int i = 0; i < count; i++) {
            Instant ts = start.plus(i, ChronoUnit.DAYS);
            double c = closeFn.applyAsDouble(i);
            double high = (i == 5) ? peakHigh : Math.min(peakHigh, c * 1.01);
            list.add(new Candle(ts.getEpochSecond(), ts, c, high, c * 0.99, c, 10_000L));
        }
        return list;
    }
}
