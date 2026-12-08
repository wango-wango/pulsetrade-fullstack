package com.pulsetrade.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.pulsetrade.model.Models.Depth;
import com.pulsetrade.model.Models.DepthLevel;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.service.QuoteService;
import com.pulsetrade.service.StockService;
import com.pulsetrade.sim.DepthGenerator;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.messaging.simp.SimpMessagingTemplate;

class MarketDataRouterTest {

    private StringRedisTemplate redis;
    private ValueOperations<String, String> valueOps;
    private ObjectMapper mapper;
    private SimpMessagingTemplate template;
    private QuoteService quoteService;
    private StockService stocks;
    private TwseMisProvider misProvider;
    private DepthGenerator depthGenerator;
    private MutableClock clock;
    private MarketDataRouter router;

    private final Stock tsmc = new Stock("2330.TW", "TSMC", "STOCK", "TWSE", "TWD",
            25_930_000_000L, 0, BigDecimal.valueOf(1050), "TWSE");

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        redis = mock(StringRedisTemplate.class);
        valueOps = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(valueOps);

        mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        template = mock(SimpMessagingTemplate.class);
        quoteService = mock(QuoteService.class);
        stocks = mock(StockService.class);
        misProvider = mock(TwseMisProvider.class);
        depthGenerator = mock(DepthGenerator.class);
        clock = new MutableClock(Instant.parse("2026-12-02T01:15:00Z"));

        when(stocks.get("2330.TW")).thenReturn(tsmc);
        when(stocks.find("2330.TW")).thenReturn(Optional.of(tsmc));
        when(misProvider.getCachedDepth("2330.TW")).thenReturn(Optional.empty());
        when(depthGenerator.generate(any(Quote.class), eq(0))).thenAnswer(inv -> {
            Quote q = inv.getArgument(0);
            return new Depth(q.symbol(), q.timestamp(),
                    List.of(new DepthLevel(q.bid(), 100)),
                    List.of(new DepthLevel(q.ask(), 100)));
        });

        router = new MarketDataRouter(redis, mapper, template, quoteService, stocks,
                misProvider, depthGenerator, clock);
    }

    @Test
    void vipRoutingWhenAliveIsolatesVipAndDoesNotFallbackPublicToVip() throws Exception {
        Quote vipQuote = sampleQuote("2330.TW", 2285.0, "FUBON_NEO");
        Quote publicQuote = sampleQuote("2330.TW", 2280.0, "TWSE_MIS");

        router.onVipQuote(
                vipQuote,
                List.of(new DepthLevel(2280.0, 145)),
                List.of(new DepthLevel(2285.0, 92)));

        assertThat(router.isFubonAlive()).isTrue();
        assertThat(router.lastHeartbeat()).contains(clock.instant());
        assertThat(router.getCachedVipDepth("2330.TW")).isPresent();

        verify(template).convertAndSend("/topic/quotes/vip/2330.TW", vipQuote);
        verify(template).convertAndSend(eq("/topic/depth/vip/2330.TW"), any(Depth.class));

        // While Fubon Neo is alive, public ticks go ONLY to public topics, NOT to /topic/quotes/vip/*
        router.onPublicQuote(publicQuote);
        verify(template).convertAndSend("/topic/quotes/2330.TW", publicQuote);
        verify(template, never()).convertAndSend("/topic/quotes/vip/2330.TW", publicQuote);

        // REST resolveQuote: admin gets VIP quote (even with extra bids/asks fields), guest gets public quote
        String vipJsonWithDepth = """
                {
                  "symbol": "2330.TW", "seq": 4012, "timestamp": "2026-12-02T01:15:00Z",
                  "price": 2285.0, "bid": 2280.0, "ask": 2285.0, "spread": 5.0,
                  "bidSize": 145, "askSize": 92, "open": 2270.0, "high": 2295.0, "low": 2265.0,
                  "prevClose": 2280.0, "change": 5.0, "changePercent": 0.22, "volume": 28412000,
                  "marketCap": 0, "currency": "TWD", "source": "FUBON_NEO", "stale": false,
                  "bids": [{"price": 2280.0, "size": 145}],
                  "asks": [{"price": 2285.0, "size": 92}]
                }
                """;
        when(valueOps.get(MarketDataRouter.VIP_KEY_PREFIX + "2330.TW")).thenReturn(vipJsonWithDepth);
        when(quoteService.get("2330.TW")).thenReturn(publicQuote);

        Quote adminResult = router.resolveQuote("2330.TW", true);
        assertThat(adminResult.source()).isEqualTo("FUBON_NEO");
        assertThat(adminResult.price()).isEqualTo(2285.0);

        Quote guestResult = router.resolveQuote("2330.TW", false);
        assertThat(guestResult.source()).isEqualTo("TWSE_MIS");
        assertThat(guestResult.price()).isEqualTo(2280.0);
    }

    @Test
    void autoFallbackAfterFiveSecondsWithoutHeartbeat() {
        Quote vipQuote = sampleQuote("2330.TW", 2285.0, "FUBON_NEO");
        Quote publicQuote = sampleQuote("2330.TW", 2280.0, "CLOSE");
        when(quoteService.get("2330.TW")).thenReturn(publicQuote);

        router.onVipQuote(vipQuote, List.of(), List.of());
        assertThat(router.isFubonAlive()).isTrue();

        // Advance 5.001 seconds with no Redis heartbeat key
        clock.advanceMillis(MarketDataRouter.HEARTBEAT_TIMEOUT_MS + 1L);
        when(valueOps.get(MarketDataRouter.HEARTBEAT_KEY)).thenReturn(null);

        assertThat(router.isFubonAlive()).isFalse();

        // Public tick must now be relayed to BOTH public and VIP STOMP topics
        router.onPublicQuote(publicQuote);
        verify(template).convertAndSend("/topic/quotes/2330.TW", publicQuote);
        verify(template).convertAndSend("/topic/quotes/vip/2330.TW", publicQuote);

        // Admin REST call must fall back to QuoteService without reading VIP Redis key
        Quote resolved = router.resolveQuote("2330.TW", true);
        assertThat(resolved).isEqualTo(publicQuote);
        verify(valueOps, never()).get(MarketDataRouter.VIP_KEY_PREFIX + "2330.TW");
    }

    @Test
    void redisHeartbeatKeyKeepsFubonAliveWithoutRecentTick() {
        Instant hb = Instant.parse("2026-12-02T01:14:59Z");
        when(valueOps.get(MarketDataRouter.HEARTBEAT_KEY)).thenReturn(hb.toString());

        assertThat(router.isFubonAlive()).isTrue();
        assertThat(router.lastHeartbeat()).contains(hb);
    }

    private static Quote sampleQuote(String symbol, double price, String source) {
        return new Quote(symbol, 1L, Instant.parse("2026-12-02T01:15:00Z"),
                price, price - 1, price + 1, 2.0, 100, 100,
                price, price, price, price, 0.0, 0.0, 1000L, 0L, "TWD", source, false);
    }

    private static final class MutableClock extends Clock {
        private final AtomicReference<Instant> current;

        MutableClock(Instant initial) {
            this.current = new AtomicReference<>(initial);
        }

        void advanceMillis(long millis) {
            current.updateAndGet(i -> i.plusMillis(millis));
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return current.get();
        }
    }
}
