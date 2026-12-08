package com.pulsetrade.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.market.MarketSyncService;
import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.AttributionItem;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.CandleResponse;
import com.pulsetrade.model.Models.DividendEvent;
import com.pulsetrade.model.Models.FundamentalsResponse;
import com.pulsetrade.model.Models.HoldingRevenueItem;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.MarketsOverview;
import com.pulsetrade.model.Models.MonthlyDividendBar;
import com.pulsetrade.model.Models.MonthlyRevenue;
import com.pulsetrade.model.Models.PortfolioInsightsResponse;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.model.Models.PositionItem;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.model.Models.StockNewsItem;
import com.pulsetrade.provider.FinMindClient;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class PortfolioInsightsServiceTest {
    private PositionService positionService;
    private CandleService candleService;
    private AnalyticsService analyticsService;
    private StockService stockService;
    private FinMindClient finMindClient;
    private MarketSyncService marketSyncService;
    private PortfolioInsightsService service;

    @BeforeEach
    void setUp() {
        positionService = mock(PositionService.class);
        candleService = mock(CandleService.class);
        analyticsService = mock(AnalyticsService.class);
        stockService = mock(StockService.class);
        finMindClient = mock(FinMindClient.class);
        marketSyncService = mock(MarketSyncService.class);

        when(candleService.candles(any(), eq(Interval.D1), anyInt(), any()))
                .thenReturn(new CandleResponse("", "1d", 0, List.of()));
        when(finMindClient.fetchDividendEvents(any(), any())).thenReturn(List.of());
        when(finMindClient.fetchStockNews(any(), any())).thenReturn(List.of());
        when(stockService.find(any())).thenReturn(Optional.empty());

        service = new PortfolioInsightsService(
                positionService,
                candleService,
                analyticsService,
                stockService,
                finMindClient,
                Optional.of(marketSyncService),
                null,
                new ObjectMapper()
        );
    }

    @Test
    void returnsCleanEmptyResponseWhenPortfolioHasNoPositions() {
        PortfolioSummary empty = new PortfolioSummary(
                Instant.parse("2026-12-07T00:00:00Z"),
                0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
                0, 0.0, 0, 0.0, List.of()
        );
        when(positionService.getPortfolio(false)).thenReturn(empty);

        PortfolioInsightsResponse res = service.getInsights(false);

        assertThat(res.todayPulse().totalMarketValue()).isZero();
        assertThat(res.todayPulse().attributions()).isEmpty();
        assertThat(res.equityCurve().points()).isEmpty();
        assertThat(res.dividends().estimatedAnnualTotal()).isZero();
        assertThat(res.revenues()).isEmpty();
        assertThat(res.news()).isEmpty();
        assertThat(res.reminders()).isEmpty();
    }

    @Test
    void computesTodayPulseAttributionAndUpDownAssetPercent() {
        // Total = 1,000,000:
        // 2330.TW: 600,000 (60%), todayPnl = +12,000 (+2.04%)
        // 2317.TW: 250,000 (25%), todayPnl = -5,000 (-1.96%)
        // 0050.TW: 150,000 (15%), todayPnl = 0 (0.0%)
        List<PositionItem> positions = List.of(
                pos("2330.TW", "台積電", 600L, 1000.0, 600_000.0, 12_000.0, 2.04, 15.0),
                pos("2317.TW", "鴻海", 1000L, 250.0, 250_000.0, -5_000.0, -1.96, -3.5),
                pos("0050.TW", "元大台灣50", 750L, 200.0, 150_000.0, 0.0, 0.0, 8.0)
        );
        stubPortfolio(1_000_000.0, 7_000.0, 0.70, positions);

        MarketIndex twii = new MarketIndex(
                "^TWII", "加權指數", "tw", 23000.0, 115.0, 0.50,
                22900.0, 23100.0, 22850.0, 22885.0, 0L, Instant.now(), "TWSE", false
        );
        when(marketSyncService.getOverview())
                .thenReturn(new MarketsOverview(Instant.now(), List.of(twii), List.of(), List.of()));

        PortfolioInsightsResponse res = service.getInsights(true);

        var pulse = res.todayPulse();
        assertThat(pulse.upAssetPercent()).isCloseTo(60.0, within(0.01));
        assertThat(pulse.downAssetPercent()).isCloseTo(25.0, within(0.01));
        assertThat(pulse.totalMarketValue()).isCloseTo(1_000_000.0, within(0.01));
        assertThat(pulse.indexChangePercent()).isCloseTo(0.50, within(0.01));
        assertThat(pulse.vsIndexPercent()).isCloseTo(0.20, within(0.01));
        assertThat(pulse.headline()).contains("領先大盤");

        // Sorted by |todayPnl| desc: 2330 (+12k), 2317 (-5k), 0050 (0)
        assertThat(pulse.attributions())
                .extracting(AttributionItem::symbol, AttributionItem::todayPnl, AttributionItem::weightPercent)
                .containsExactly(
                        org.assertj.core.groups.Tuple.tuple("2330.TW", 12_000.0, 60.0),
                        org.assertj.core.groups.Tuple.tuple("2317.TW", -5_000.0, 25.0),
                        org.assertj.core.groups.Tuple.tuple("0050.TW", 0.0, 15.0)
                );
    }

    @Test
    void computesEquityCurveDrawdownAndBenchmarkComparison() {
        // 1 position: 2330.TW qty=1000
        // Day 0..10: closes climb 100 -> 120 (peak = 120,000)
        // Day 11..25: closes pull back to 108 (drawdown = (108k - 120k)/120k = -10.0%, peakRatio = 90.0%)
        List<PositionItem> positions = List.of(
                pos("2330.TW", "台積電", 1000L, 108.0, 108_000.0, -1_000.0, -0.92, 8.0)
        );
        stubPortfolio(108_000.0, -1_000.0, -0.92, positions);

        List<Candle> stockCandles = new ArrayList<>();
        List<Candle> twiiCandles = new ArrayList<>();
        LocalDate start = LocalDate.of(2026, 10, 1);
        for (int i = 0; i <= 25; i++) {
            LocalDate d = start.plusDays(i);
            Instant ts = d.atStartOfDay(ZoneOffset.UTC).toInstant();
            double close = i <= 10 ? 100.0 + i * 2.0 : 120.0 - (i - 10) * 0.8;
            stockCandles.add(new Candle(ts.getEpochSecond(), ts, close, close, close, close, 1000L));
            double twiiClose = 20_000.0 + i * 10.0; // steady slight up
            twiiCandles.add(new Candle(ts.getEpochSecond(), ts, twiiClose, twiiClose, twiiClose, twiiClose, 1000L));
        }

        when(candleService.candles("2330.TW", Interval.D1, 260, null))
                .thenReturn(new CandleResponse("2330.TW", "1d", stockCandles.size(), stockCandles));
        when(candleService.candles("^TWII", Interval.D1, 260, null))
                .thenReturn(new CandleResponse("^TWII", "1d", twiiCandles.size(), twiiCandles));

        PortfolioInsightsResponse res = service.getInsights(false);

        var curve = res.equityCurve();
        assertThat(curve.points()).hasSize(26);
        assertThat(curve.points().get(10).portfolioValue()).isCloseTo(120_000.0, within(0.01));
        assertThat(curve.points().get(10).drawdownPercent()).isZero();
        assertThat(curve.currentDrawdownPercent()).isCloseTo(-10.0, within(0.05));
        assertThat(res.todayPulse().peakRatioPercent()).isCloseTo(90.0, within(0.05));
        assertThat(curve.drawdownHeadline()).contains("10.0%");
        assertThat(curve.vsBenchmarkHeadline()).isNotBlank();
    }

    @Test
    void aggregatesDividendsByMonthUsingLatest12MonthWindow() {
        // Total market value = 1,000,000
        // 2330.TW (qty 1000): quarterly cash 4.0 in 2025-06 (excluded as >12m before 2026-06),
        //   2025-09 (4.0), 2025-12 (4.5), 2026-03 (4.5), 2026-06 (5.0) => total 18,000
        // 2317.TW (qty 2000): annual cash 6.0 in 2026-06 => total 12,000
        // Combined annual = 30,000; monthlyAvg = 2,500; yield = 3.00%
        // Month 6 bar: 2317 (12,000) + 2330 (5,000) = 17,000
        List<PositionItem> positions = List.of(
                pos("2330.TW", "台積電", 1000L, 600.0, 600_000.0, 0.0, 0.0, 10.0),
                pos("2317.TW", "鴻海", 2000L, 200.0, 400_000.0, 0.0, 0.0, 5.0)
        );
        stubPortfolio(1_000_000.0, 0.0, 0.0, positions);

        when(finMindClient.fetchDividendEvents(eq("2330.TW"), any())).thenReturn(List.of(
                new DividendEvent("2026-06-12", 2026, 6, 5.0),
                new DividendEvent("2026-03-18", 2026, 3, 4.5),
                new DividendEvent("2025-12-12", 2025, 12, 4.5),
                new DividendEvent("2025-09-12", 2025, 9, 4.0),
                new DividendEvent("2025-06-13", 2025, 6, 4.0) // outside 12m window
        ));
        when(finMindClient.fetchDividendEvents(eq("2317.TW"), any())).thenReturn(List.of(
                new DividendEvent("2026-06-20", 2026, 6, 6.0)
        ));

        PortfolioInsightsResponse res = service.getInsights(false);

        var div = res.dividends();
        assertThat(div.estimatedAnnualTotal()).isCloseTo(30_000.0, within(0.01));
        assertThat(div.monthlyAverage()).isCloseTo(2_500.0, within(0.01));
        assertThat(div.portfolioYieldPercent()).isCloseTo(3.0, within(0.01));
        assertThat(div.monthlyBars()).hasSize(12);

        MonthlyDividendBar june = div.monthlyBars().get(5);
        assertThat(june.month()).isEqualTo(6);
        assertThat(june.amount()).isCloseTo(17_000.0, within(0.01));
        assertThat(june.contributors()).hasSize(2);
        assertThat(june.contributors().get(0).symbol()).isEqualTo("2317.TW");
        assertThat(june.contributors().get(0).amount()).isCloseTo(12_000.0, within(0.01));
        assertThat(june.contributors().get(1).symbol()).isEqualTo("2330.TW");
        assertThat(june.contributors().get(1).amount()).isCloseTo(5_000.0, within(0.01));

        // Events sorted by exDate desc (5 total events within window)
        assertThat(div.events()).hasSize(5);
        assertThat(div.events().get(0).exDate()).isEqualTo("2026-06-20");
    }

    @Test
    void computesRevenueYoyStreakSortingSkipsEtfsAndBuildsNewsAndReminders() {
        List<PositionItem> positions = List.of(
                pos("2330.TW", "台積電", 1000L, 1000.0, 500_000.0, 5_000.0, 1.0, 20.0),
                pos("2454.TW", "聯發科", 200L, 1250.0, 250_000.0, -2_000.0, -0.8, -5.0),
                pos("0050.TW", "元大台灣50", 1000L, 250.0, 250_000.0, 1_000.0, 0.4, 8.0)
        );
        stubPortfolio(1_000_000.0, 4_000.0, 0.4, positions);

        when(stockService.find("0050.TW")).thenReturn(Optional.of(
                new Stock("0050.TW", "元大台灣50", "ETF", "TWSE", "TWD", 0L, 2, BigDecimal.valueOf(250), "TWSE")));
        when(stockService.find("2330.TW")).thenReturn(Optional.of(
                new Stock("2330.TW", "台積電", "STOCK", "TWSE", "TWD", 0L, 2, BigDecimal.valueOf(1000), "TWSE")));
        when(stockService.find("2454.TW")).thenReturn(Optional.of(
                new Stock("2454.TW", "聯發科", "STOCK", "TWSE", "TWD", 0L, 2, BigDecimal.valueOf(1250), "TWSE")));

        // 2330: 3-month positive YoY streak, latest +25.0%
        when(analyticsService.fundamentals("2330.TW")).thenReturn(new FundamentalsResponse(
                "2330.TW", "CACHE",
                List.of(
                        new MonthlyRevenue("2026-07", 250_000_000_000L, -2.0, -1.0),
                        new MonthlyRevenue("2026-08", 260_000_000_000L, 10.0, 4.0),
                        new MonthlyRevenue("2026-09", 270_000_000_000L, 18.0, 3.8),
                        new MonthlyRevenue("2026-10", 300_000_000_000L, 25.0, 11.1)
                ),
                List.of(), List.of(), List.of(), List.of()
        ));

        // 2454: latest +32.0% (higher YoY than 2330 -> should sort first), streak = 1, holdingPnl = -5%
        when(analyticsService.fundamentals("2454.TW")).thenReturn(new FundamentalsResponse(
                "2454.TW", "CACHE",
                List.of(
                        new MonthlyRevenue("2026-09", 45_000_000_000L, -5.0, -2.0),
                        new MonthlyRevenue("2026-10", 52_000_000_000L, 32.0, 15.5)
                ),
                List.of(), List.of(), List.of(), List.of()
        ));

        when(finMindClient.fetchStockNews(eq("2330.TW"), any())).thenReturn(List.of(
                new StockNewsItem("2026-12-06 09:00:00", "AI 晶片需求爆棚", "經濟日報", "https://example.com/a"),
                new StockNewsItem("2026-12-05 08:00:00", "共同重複新聞標題", "工商時報", "https://example.com/b")
        ));
        when(finMindClient.fetchStockNews(eq("2454.TW"), any())).thenReturn(List.of(
                new StockNewsItem("2026-12-05 08:00:00", "共同重複新聞標題", "工商時報", "https://example.com/b")
        ));

        PortfolioInsightsResponse res = service.getInsights(true);

        // 0050.TW excluded; 2454.TW (+32%) sorted before 2330.TW (+25%)
        assertThat(res.revenues()).hasSize(2);
        HoldingRevenueItem first = res.revenues().get(0);
        assertThat(first.symbol()).isEqualTo("2454.TW");
        assertThat(first.revenueBillion()).isCloseTo(520.0, within(0.01));
        assertThat(first.growthStreakMonths()).isEqualTo(1);
        assertThat(first.advice()).contains("營收年增強勁但股價尚未反映");

        HoldingRevenueItem second = res.revenues().get(1);
        assertThat(second.symbol()).isEqualTo("2330.TW");
        assertThat(second.revenueBillion()).isCloseTo(3000.0, within(0.01));
        assertThat(second.growthStreakMonths()).isEqualTo(3);
        assertThat(second.history12m()).hasSize(4);

        // Deduplicated news (2 unique titles)
        assertThat(res.news()).hasSize(2);
        assertThat(res.news().get(0).title()).isEqualTo("AI 晶片需求爆棚");
        assertThat(res.news().get(0).weightPercent()).isCloseTo(50.0, within(0.01));

        // 3 actionable reminders
        assertThat(res.reminders()).hasSize(3);
        assertThat(res.reminders().get(0)).contains("台積電");
        assertThat(res.reminders().get(1)).contains("聯發科");
        assertThat(res.reminders().get(2)).contains("AI 晶片需求爆棚");
    }

    private void stubPortfolio(double totalMarketValue, double todayPnl, double todayPnlPct,
                               List<PositionItem> positions) {
        PortfolioSummary summary = new PortfolioSummary(
                Instant.parse("2026-12-07T00:00:00Z"),
                totalMarketValue, totalMarketValue * 0.9,
                todayPnl, todayPnlPct, 0.0, 0.0, 0.0,
                0, 0.0, 0, 0.0, positions
        );
        when(positionService.getPortfolio(anyBoolean())).thenReturn(summary);
    }

    private static PositionItem pos(String symbol, String name, long qty, double currentPrice,
                                    double marketValue, double todayPnl, double todayPnlPct,
                                    double unrealizedPnlPct) {
        return new PositionItem(
                symbol, name, "TWSE", "TWD", qty,
                currentPrice, currentPrice, currentPrice,
                marketValue, marketValue,
                todayPnl, todayPnlPct,
                marketValue * (unrealizedPnlPct / 100.0), unrealizedPnlPct, 0.0
        );
    }
}
