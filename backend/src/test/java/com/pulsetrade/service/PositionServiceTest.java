package com.pulsetrade.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.pulsetrade.model.Models.CreateTradeRequest;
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
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class PositionServiceTest {
    private TradeRepository tradeRepo;
    private StockService stockService;
    private MarketDataRouter router;
    private PositionService service;

    private static final Stock TSMC = new Stock(
            "2330.TW", "台積電", "STOCK", "TWSE", "TWD", 25_932_000_000L, 2, BigDecimal.valueOf(600), "TWSE");
    private static final Stock ETF_0050 = new Stock(
            "0050.TW", "元大台灣50", "ETF", "TWSE", "TWD", 0L, 2, BigDecimal.valueOf(180), "TWSE");
    private static final Stock AAPL = new Stock(
            "AAPL", "Apple Inc.", "STOCK", "NASDAQ", "USD", 15_000_000_000L, 2, BigDecimal.valueOf(220), "US");

    @BeforeEach
    void setUp() {
        tradeRepo = mock(TradeRepository.class);
        stockService = mock(StockService.class);
        router = mock(MarketDataRouter.class);
        service = new PositionService(
                tradeRepo, stockService, router,
                0.001425, 0.6, 20.0, 0.003, 0.001);

        when(stockService.get("2330.TW")).thenReturn(TSMC);
        when(stockService.find("2330.TW")).thenReturn(Optional.of(TSMC));
        when(stockService.get("0050.TW")).thenReturn(ETF_0050);
        when(stockService.find("0050.TW")).thenReturn(Optional.of(ETF_0050));
        when(stockService.get("AAPL")).thenReturn(AAPL);
        when(stockService.find("AAPL")).thenReturn(Optional.of(AAPL));
    }

    @Test
    void calculatesTaiwanFeeWithDiscountAndMinimumAndTaxForStockVsEtf() {
        // Small trade: 100 * 100 = 10,000 -> floor(10,000 * 0.001425 * 0.6) = 8 -> min 20
        assertThat(service.calculateTwFee(10_000.0)).isEqualTo(20.0);
        // Large trade: 1,000,000 -> floor(1,000,000 * 0.001425 * 0.6) = 855
        assertThat(service.calculateTwFee(1_000_000.0)).isEqualTo(855.0);
        // Stock tax: 0.3% = 3,000; ETF tax: 0.1% = 1,000
        assertThat(service.calculateTwTax(1_000_000.0, false)).isEqualTo(3000.0);
        assertThat(service.calculateTwTax(1_000_000.0, true)).isEqualTo(1000.0);
    }

    @Test
    void createTradeDefaultsTaiwanStockAndEtfFeesAndTaxes() {
        when(tradeRepo.insert(any(), anyString(), anyString(), anyLong(), anyDouble(), anyDouble(), anyDouble(), any(), any()))
                .thenAnswer(inv -> new TradeRow(
                        1L,
                        inv.getArgument(0),
                        inv.getArgument(1),
                        inv.getArgument(2),
                        inv.getArgument(3),
                        inv.getArgument(4),
                        inv.getArgument(5),
                        inv.getArgument(6),
                        inv.getArgument(7),
                        inv.getArgument(8)));

        // BUY 0050.TW: 1000 @ 200 = 200,000 -> fee = floor(171) = 171, tax = 0
        TradeRecord etfBuy = service.createTrade(new CreateTradeRequest(
                "0050.TW", "BUY", 1000L, 200.0, null, null, Instant.parse("2026-01-01T01:00:00Z"), "buy etf"));
        assertThat(etfBuy.fee()).isEqualTo(171.0);
        assertThat(etfBuy.tax()).isEqualTo(0.0);

        // SELL 0050.TW: 500 @ 200 = 100,000 -> fee = floor(85.5) = 85, ETF tax = floor(100) = 100
        when(tradeRepo.findByUserAndSymbolAsc(PositionService.DEMO_USER_ID, "0050.TW"))
                .thenReturn(List.of(new TradeRow(1L, PositionService.DEMO_USER_ID, "0050.TW", "BUY",
                        1000L, 200.0, 171.0, 0.0, Instant.parse("2026-01-01T01:00:00Z"), null)));
        TradeRecord etfSell = service.createTrade(new CreateTradeRequest(
                "0050.TW", "SELL", 500L, 200.0, null, null, Instant.parse("2026-01-02T01:00:00Z"), null));
        assertThat(etfSell.fee()).isEqualTo(85.0);
        assertThat(etfSell.tax()).isEqualTo(100.0);

        // BUY US stock AAPL: default fee = 0, tax = 0
        TradeRecord usBuy = service.createTrade(new CreateTradeRequest(
                "AAPL", "BUY", 10L, 220.0, null, null, Instant.parse("2026-01-01T01:00:00Z"), null));
        assertThat(usBuy.fee()).isEqualTo(0.0);
        assertThat(usBuy.tax()).isEqualTo(0.0);
    }

    @Test
    void handCalculatedMovingAverageCostAndPartialSellPnl() {
        Instant t1 = Instant.parse("2026-01-01T02:00:00Z");
        Instant t2 = Instant.parse("2026-01-02T02:00:00Z");
        Instant t3 = Instant.parse("2026-01-03T02:00:00Z");

        // BUY 1000 @ 500 (fee 427) -> cost 500,427
        // BUY 1000 @ 600 (fee 513) -> cost 1,100,940, avg 550.47
        // SELL 1000 @ 700 (fee 598, tax 2100) -> proceeds 697,302, soldCost 550,470
        //   realizedPnl = 146,832; remaining 1000 shares, costBasis 550,470, avgCost 550.47
        when(tradeRepo.findAllByUserAsc(PositionService.DEMO_USER_ID)).thenReturn(List.of(
                new TradeRow(1L, PositionService.DEMO_USER_ID, "2330.TW", "BUY", 1000L, 500.0, 427.0, 0.0, t1, null),
                new TradeRow(2L, PositionService.DEMO_USER_ID, "2330.TW", "BUY", 1000L, 600.0, 513.0, 0.0, t2, null),
                new TradeRow(3L, PositionService.DEMO_USER_ID, "2330.TW", "SELL", 1000L, 700.0, 598.0, 2100.0, t3, null)
        ));

        // Live quote: price 650, prevClose 640
        // marketValue = 650,000; estSellFee = 555; estSellTax = 1,950
        // unrealizedPnl = 650,000 - 550,470 - 555 - 1,950 = 97,025
        // unrealizedPnlPercent = 97,025 / 550,470 * 100 = 17.63%
        // todayPnl = (650 - 640) * 1000 = 10,000; todayPnlPercent = 10,000 / 640,000 * 100 = 1.56%
        Quote quote = new Quote("2330.TW", 1L, Instant.now(), 650.0, 649.0, 651.0, 2.0,
                10, 10, 645.0, 655.0, 640.0, 640.0, 10.0, 1.56, 20_000L, 0L, "TWD", "LIVE", false);
        when(router.resolveQuote(eq("2330.TW"), eq(false))).thenReturn(quote);

        PortfolioSummary summary = service.getPortfolio(false);

        assertThat(summary.positions()).hasSize(1);
        PositionItem item = summary.positions().get(0);
        assertThat(item.symbol()).isEqualTo("2330.TW");
        assertThat(item.quantity()).isEqualTo(1000L);
        assertThat(item.avgCost()).isEqualTo(550.47);
        assertThat(item.costBasis()).isEqualTo(550_470.0);
        assertThat(item.marketValue()).isEqualTo(650_000.0);
        assertThat(item.realizedPnl()).isEqualTo(146_832.0);
        assertThat(item.unrealizedPnl()).isEqualTo(97_025.0);
        assertThat(item.unrealizedPnlPercent()).isEqualTo(17.63);
        assertThat(item.todayPnl()).isEqualTo(10_000.0);
        assertThat(item.todayPnlPercent()).isEqualTo(1.56);

        assertThat(summary.totalMarketValue()).isEqualTo(650_000.0);
        assertThat(summary.totalCost()).isEqualTo(550_470.0);
        assertThat(summary.realizedPnl()).isEqualTo(146_832.0);
        assertThat(summary.unrealizedPnl()).isEqualTo(97_025.0);
        assertThat(summary.todayPnl()).isEqualTo(10_000.0);
        assertThat(summary.winningCount()).isEqualTo(1);
        assertThat(summary.winningAmount()).isEqualTo(97_025.0);
        assertThat(summary.losingCount()).isEqualTo(0);
        assertThat(summary.losingAmount()).isEqualTo(0.0);
    }

    @Test
    void rejectsOversellWithValidationError() {
        when(tradeRepo.findByUserAndSymbolAsc(PositionService.DEMO_USER_ID, "2330.TW"))
                .thenReturn(List.of(new TradeRow(1L, PositionService.DEMO_USER_ID, "2330.TW", "BUY",
                        1000L, 500.0, 427.0, 0.0, Instant.parse("2026-01-01T02:00:00Z"), null)));

        CreateTradeRequest oversell = new CreateTradeRequest(
                "2330.TW", "SELL", 1500L, 600.0, null, null, Instant.parse("2026-01-02T02:00:00Z"), null);

        assertThatThrownBy(() -> service.createTrade(oversell))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> {
                    ApiException apiEx = (ApiException) ex;
                    assertThat(apiEx.status()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(apiEx.errors()).isNotEmpty();
                    assertThat(apiEx.errors().get(0).message()).contains("sell quantity exceeds held position");
                    assertThat(apiEx.errors().get(0).message()).contains("超過目前持有股數");
                });
    }

    @Test
    void updateTradeSucceedsAndRejectsOversellOnEditOrDelete() {
        Instant t1 = Instant.parse("2026-01-01T02:00:00Z");
        Instant t2 = Instant.parse("2026-01-02T02:00:00Z");
        TradeRow buyRow = new TradeRow(1L, PositionService.DEMO_USER_ID, "2330.TW", "BUY",
                1000L, 500.0, 427.0, 0.0, t1, "initial");
        TradeRow sellRow = new TradeRow(2L, PositionService.DEMO_USER_ID, "2330.TW", "SELL",
                600L, 550.0, 282.0, 990.0, t2, "partial");

        when(tradeRepo.findByIdAndUser(1L, PositionService.DEMO_USER_ID)).thenReturn(Optional.of(buyRow));
        when(tradeRepo.findByUserAndSymbolAsc(PositionService.DEMO_USER_ID, "2330.TW"))
                .thenReturn(List.of(buyRow, sellRow));

        // Reducing BUY qty from 1000 -> 500 would make subsequent SELL 600 oversell -> rejected
        CreateTradeRequest shrinkBuy = new CreateTradeRequest(
                "2330.TW", "BUY", 500L, 500.0, null, null, t1, "shrink");
        assertThatThrownBy(() -> service.updateTrade(1L, shrinkBuy))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).status()).isEqualTo(HttpStatus.BAD_REQUEST));

        // Deleting BUY row when SELL 600 exists -> rejected
        assertThatThrownBy(() -> service.deleteTrade(1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).status()).isEqualTo(HttpStatus.BAD_REQUEST));

        // Valid update: BUY qty 1000 -> 1200 @ 510
        CreateTradeRequest validEdit = new CreateTradeRequest(
                "2330.TW", "BUY", 1200L, 510.0, 500.0, 0.0, t1, "edited");
        when(tradeRepo.update(eq(1L), eq(PositionService.DEMO_USER_ID), eq("2330.TW"), eq("BUY"),
                eq(1200L), eq(510.0), eq(500.0), eq(0.0), eq(t1), eq("edited")))
                .thenReturn(Optional.of(new TradeRow(1L, PositionService.DEMO_USER_ID, "2330.TW", "BUY",
                        1200L, 510.0, 500.0, 0.0, t1, "edited")));

        TradeRecord updated = service.updateTrade(1L, validEdit);
        assertThat(updated.quantity()).isEqualTo(1200L);
        assertThat(updated.price()).isEqualTo(510.0);
        assertThat(updated.note()).isEqualTo("edited");
    }

    @Test
    void handlesExDividendReferencePriceForCachedVsLiveQuotesAndStalePropagation() {
        LocalDate exDivDate = LocalDate.of(2026, 6, 18);
        Clock fixedClock = Clock.fixed(
                exDivDate.atTime(10, 0).atZone(ZoneId.of("Asia/Taipei")).toInstant(),
                ZoneId.of("Asia/Taipei"));
        PositionService exDivService = new PositionService(
                tradeRepo, stockService, router,
                0.001425, 0.6, 20.0, 0.003, 0.001,
                (symbol, date) -> ("2330.TW".equals(symbol) && exDivDate.equals(date)) ? 4.5 : 0.0,
                fixedClock);

        when(tradeRepo.findAllByUserAsc(PositionService.DEMO_USER_ID)).thenReturn(List.of(
                new TradeRow(1L, PositionService.DEMO_USER_ID, "2330.TW", "BUY",
                        1000L, 900.0, 769.0, 0.0, Instant.parse("2026-01-01T02:00:00Z"), null)
        ));

        // 1) CACHE quote (stale=true): prevClose=1000 is unadjusted -> ex-div referencePrice = 1000 - 4.5 = 995.5
        //    currentPrice=1005.5 -> todayPnl = (1005.5 - 995.5) * 1000 = +10,000; todayPnlPercent = 10,000 / 995,500 * 100 = 1.00%
        Instant quoteTs = Instant.parse("2026-06-18T02:00:00Z");
        Quote cachedQuote = new Quote("2330.TW", 1L, quoteTs, 1005.5, 1005.0, 1006.0, 1.0,
                10, 10, 996.0, 1008.0, 995.0, 1000.0, 5.5, 0.55, 15_000L, 0L, "TWD", "CACHE", true);
        when(router.resolveQuote(eq("2330.TW"), eq(false))).thenReturn(cachedQuote);

        PortfolioSummary cachedSummary = exDivService.getPortfolio(false);
        PositionItem cachedItem = cachedSummary.positions().get(0);
        assertThat(cachedItem.referencePrice()).isEqualTo(995.5);
        assertThat(cachedItem.exDividendAdjusted()).isTrue();
        assertThat(cachedItem.cashDividendToday()).isEqualTo(4.5);
        assertThat(cachedItem.todayPnl()).isEqualTo(10_000.0);
        assertThat(cachedItem.todayPnlPercent()).isEqualTo(1.0);
        assertThat(cachedItem.quoteSource()).isEqualTo("CACHE");
        assertThat(cachedItem.stale()).isTrue();
        assertThat(cachedItem.quoteTimestamp()).isEqualTo(quoteTs);

        // 2) LIVE quote: upstream MIS prevClose=995.5 is ALREADY ex-dividend adjusted -> must NOT double-subtract
        Quote liveQuote = new Quote("2330.TW", 2L, quoteTs, 1005.5, 1005.0, 1006.0, 1.0,
                10, 10, 996.0, 1008.0, 995.0, 995.5, 10.0, 1.0, 20_000L, 0L, "TWD", "LIVE", false);
        when(router.resolveQuote(eq("2330.TW"), eq(false))).thenReturn(liveQuote);

        PortfolioSummary liveSummary = exDivService.getPortfolio(false);
        PositionItem liveItem = liveSummary.positions().get(0);
        assertThat(liveItem.referencePrice()).isEqualTo(995.5);
        assertThat(liveItem.exDividendAdjusted()).isTrue();
        assertThat(liveItem.todayPnl()).isEqualTo(10_000.0);
        assertThat(liveItem.quoteSource()).isEqualTo("LIVE");
        assertThat(liveItem.stale()).isFalse();
    }
}
