package com.pulsetrade.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.pulsetrade.market.MarketSyncService;
import com.pulsetrade.model.Models.HeavyweightItem;
import com.pulsetrade.model.Models.HeavyweightsResponse;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.MarketsOverview;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.SectorFlowItem;
import com.pulsetrade.model.Models.SectorFlowsResponse;
import com.pulsetrade.stream.MarketDataRouter;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

class QuantMarketServiceTest {
    private MarketSyncService marketSync;
    private StockService stockService;
    private QuoteService quoteService;
    private MarketDataRouter router;
    private StringRedisTemplate redis;
    private ValueOperations<String, String> valueOps;
    private ObjectMapper mapper;
    private Map<String, String> redisStore;
    private QuantMarketService service;

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        marketSync = mock(MarketSyncService.class);
        stockService = mock(StockService.class);
        quoteService = mock(QuoteService.class);
        router = mock(MarketDataRouter.class);
        redis = mock(StringRedisTemplate.class);
        valueOps = mock(ValueOperations.class);
        mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        redisStore = new HashMap<>();

        when(redis.opsForValue()).thenReturn(valueOps);
        when(valueOps.multiGet(anyCollection())).thenAnswer(inv -> {
            Collection<String> keys = inv.getArgument(0);
            List<String> out = new ArrayList<>(keys.size());
            for (String k : keys) {
                out.add(redisStore.get(k));
            }
            return out;
        });
        when(stockService.find(anyString())).thenReturn(Optional.empty());
        when(router.isFubonAlive()).thenReturn(false);

        MarketIndex taiex = new MarketIndex(
                "^TWII", "加權指數", "tw", 23000.0, 150.0, 0.66,
                22900.0, 23050.0, 22880.0, 22850.0, 0L, Instant.now(), "LIVE", false);
        when(marketSync.getOverview()).thenReturn(new MarketsOverview(
                Instant.now(), List.of(taiex), List.of(), List.of()));

        service = new QuantMarketService(
                Optional.of(marketSync), stockService, quoteService, router, redis, mapper);
    }

    @Test
    void computesContributionPointsAndSortsByAbsoluteContributionDescending() throws Exception {
        // 2330.TW weight 36.5%, +1.0% on TAIEX 23000 -> 23000 * 0.365 * 0.01 = 83.95
        putPublicQuote("2330.TW", 1000.0, 10.0, 1.0, 30_000_000L, "LIVE");
        // 2454.TW weight 4.2%, -5.0% on TAIEX 23000 -> 23000 * 0.042 * -0.05 = -48.30
        putPublicQuote("2454.TW", 1300.0, -68.0, -5.0, 10_000_000L, "LIVE");
        // 2317.TW weight 4.1%, +2.0% on TAIEX 23000 -> 23000 * 0.041 * 0.02 = 18.86
        putPublicQuote("2317.TW", 200.0, 4.0, 2.0, 50_000_000L, "LIVE");

        HeavyweightsResponse resp = service.heavyweights(false);

        assertThat(resp.indexPrice()).isEqualTo(23000.0);
        assertThat(resp.indexChange()).isEqualTo(150.0);
        assertThat(resp.indexChangePercent()).isEqualTo(0.66);
        assertThat(resp.items()).hasSize(30);
        assertThat(resp.upCount()).isEqualTo(2);
        assertThat(resp.downCount()).isEqualTo(1);
        assertThat(resp.flatCount()).isEqualTo(27);

        // Top 3 sorted by |contributionPoints| descending: 2330 (+83.95), 2454 (-48.30), 2317 (+18.86)
        HeavyweightItem first = resp.items().get(0);
        HeavyweightItem second = resp.items().get(1);
        HeavyweightItem third = resp.items().get(2);

        assertThat(first.symbol()).isEqualTo("2330.TW");
        assertThat(first.contributionPoints()).isEqualTo(83.95);
        assertThat(first.turnoverBillion()).isEqualTo(300.0);

        assertThat(second.symbol()).isEqualTo("2454.TW");
        assertThat(second.contributionPoints()).isEqualTo(-48.3);
        assertThat(second.turnoverBillion()).isEqualTo(130.0);

        assertThat(third.symbol()).isEqualTo("2317.TW");
        assertThat(third.contributionPoints()).isEqualTo(18.86);
        assertThat(third.turnoverBillion()).isEqualTo(100.0);

        // Total contribution = 83.95 - 48.30 + 18.86 = 54.51
        assertThat(resp.totalContribution()).isEqualTo(54.51);
    }

    @Test
    void fallsBackToDefaultTaiexPriceWhenOverviewUnavailable() throws Exception {
        QuantMarketService noSyncService = new QuantMarketService(
                Optional.empty(), stockService, quoteService, router, redis, mapper);
        // 2330.TW weight 36.5%, +1.0% on default 22000 -> 22000 * 0.365 * 0.01 = 80.30
        putPublicQuote("2330.TW", 1000.0, 10.0, 1.0, 10_000_000L, "LIVE");

        HeavyweightsResponse resp = noSyncService.heavyweights(false);

        assertThat(resp.indexPrice()).isEqualTo(22000.0);
        assertThat(resp.items().get(0).symbol()).isEqualTo("2330.TW");
        assertThat(resp.items().get(0).contributionPoints()).isEqualTo(80.3);
    }

    @Test
    void prefersVipRedisQuotesForAdminWhenFubonAlive() throws Exception {
        when(router.isFubonAlive()).thenReturn(true);
        putPublicQuote("2330.TW", 1000.0, 10.0, 1.0, 10_000_000L, "PUBLIC");
        putVipQuote("2330.TW", 1020.0, 30.0, 3.0, 20_000_000L, "FUBON_NEO");

        HeavyweightsResponse adminResp = service.heavyweights(true);
        HeavyweightsResponse userResp = service.heavyweights(false);

        HeavyweightItem adminTs = adminResp.items().get(0);
        HeavyweightItem userTs = userResp.items().get(0);

        assertThat(adminTs.source()).isEqualTo("FUBON_NEO");
        assertThat(adminTs.price()).isEqualTo(1020.0);
        assertThat(userTs.source()).isEqualTo("PUBLIC");
        assertThat(userTs.price()).isEqualTo(1000.0);
    }

    @Test
    void classifiesAllFourSectorQuadrantsAccurately() {
        assertThat(QuantMarketService.classifyQuadrant(12.5, 4.2)).isEqualTo("SURGE");
        assertThat(QuantMarketService.classifyQuadrant(0.0, 0.0)).isEqualTo("SURGE");
        assertThat(QuantMarketService.classifyQuadrant(5.0, -1.2)).isEqualTo("ROTATE");
        assertThat(QuantMarketService.classifyQuadrant(-5.0, 1.2)).isEqualTo("WATCH");
        assertThat(QuantMarketService.classifyQuadrant(-12.5, -4.2)).isEqualTo("EBB");
    }

    @Test
    void aggregatesSectorFlowsAcrossTenSectorsWithQuadrants() throws Exception {
        // Foundry: strong positive flow & all up -> SURGE
        putPublicQuote("2330.TW", 1000.0, 30.0, 3.0, 30_000_000L, "LIVE"); // +300B
        putPublicQuote("3711.TW", 160.0, 4.8, 3.0, 10_000_000L, "LIVE");   // +16B
        putPublicQuote("2303.TW", 50.0, 1.5, 3.0, 20_000_000L, "LIVE");    // +10B

        // Shipping: strong negative flow & down -> EBB
        putPublicQuote("2603.TW", 200.0, -6.0, -3.0, 25_000_000L, "LIVE"); // -50B

        // Finance: big net inflow on 2881, but 3 smaller banks slightly down -> netFlow > 0, avgChange < 0, up < down -> ROTATE
        putPublicQuote("2881.TW", 90.0, 2.7, 3.0, 10_000_000L, "LIVE");    // +9B
        putPublicQuote("2882.TW", 60.0, -1.2, -2.0, 1_000_000L, "LIVE");   // -0.4B
        putPublicQuote("2891.TW", 35.0, -0.7, -2.0, 1_000_000L, "LIVE");   // -0.23B
        putPublicQuote("2886.TW", 40.0, -0.8, -2.0, 1_000_000L, "LIVE");   // -0.27B

        // IC Design: netFlow < 0 (large cap down), but 2 peers up -> momentum > 0 -> WATCH
        putPublicQuote("2454.TW", 1300.0, -39.0, -3.0, 200_000L, "LIVE");  // -2.6B
        putPublicQuote("3008.TW", 2500.0, 50.0, 2.0, 20_000L, "LIVE");     // +0.33B
        putPublicQuote("3443.TW", 1400.0, 28.0, 2.0, 20_000L, "LIVE");     // +0.19B

        SectorFlowsResponse resp = service.sectorFlows(false);

        assertThat(resp.tradeDate()).isEqualTo(LocalDate.now(ZoneId.of("Asia/Taipei")).toString());
        assertThat(resp.sectors()).hasSize(10);

        Map<String, SectorFlowItem> bySector = new HashMap<>();
        for (SectorFlowItem item : resp.sectors()) {
            bySector.put(item.sector(), item);
        }

        SectorFlowItem foundry = bySector.get(QuantMarketService.SECTOR_FOUNDRY);
        assertThat(foundry.netFlowBillion()).isEqualTo(326.0);
        assertThat(foundry.upCount()).isEqualTo(3);
        assertThat(foundry.downCount()).isEqualTo(0);
        assertThat(foundry.quadrant()).isEqualTo("SURGE");
        assertThat(foundry.topStocks().get(0).symbol()).isEqualTo("2330.TW");

        SectorFlowItem shipping = bySector.get(QuantMarketService.SECTOR_SHIPPING);
        assertThat(shipping.netFlowBillion()).isEqualTo(-50.0);
        assertThat(shipping.quadrant()).isEqualTo("EBB");

        SectorFlowItem finance = bySector.get(QuantMarketService.SECTOR_FINANCE);
        assertThat(finance.netFlowBillion()).isPositive();
        assertThat(finance.momentumBillion()).isNegative();
        assertThat(finance.quadrant()).isEqualTo("ROTATE");

        SectorFlowItem icDesign = bySector.get(QuantMarketService.SECTOR_IC_DESIGN);
        assertThat(icDesign.netFlowBillion()).isNegative();
        assertThat(icDesign.momentumBillion()).isPositive();
        assertThat(icDesign.quadrant()).isEqualTo("WATCH");
    }

    private void putPublicQuote(String symbol, double price, double change, double changePct, long volume, String source)
            throws Exception {
        Quote q = new Quote(symbol, 1L, Instant.now(), price, price, price, 0.0, 0, 0,
                price, price, price, price - change, change, changePct, volume, 0L, "TWD", source, false);
        redisStore.put(QuoteService.KEY_PREFIX + symbol, mapper.writeValueAsString(q));
    }

    private void putVipQuote(String symbol, double price, double change, double changePct, long volume, String source)
            throws Exception {
        Quote q = new Quote(symbol, 1L, Instant.now(), price, price, price, 0.0, 0, 0,
                price, price, price, price - change, change, changePct, volume, 0L, "TWD", source, false);
        redisStore.put(MarketDataRouter.VIP_KEY_PREFIX + symbol, mapper.writeValueAsString(q));
    }
}
