package com.pulsetrade.market;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TwelveDataProvider;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.provider.TwseMisProvider.MisBatchResult;
import com.pulsetrade.repo.CandleRepository;
import com.pulsetrade.stream.RedisQuotePublisher;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

class QuoteFallbackChainTest {
    private StringRedisTemplate redis;
    private ValueOperations<String, String> valueOps;
    private ObjectMapper mapper;
    private MarketClock clock;
    private TwseMisProvider misProvider;
    private TwelveDataProvider twelveData;
    private CandleRepository candleRepo;
    private RedisQuotePublisher publisher;
    private QuoteFallbackChain chain;

    private final Stock tsmc = new Stock("2330.TW", "台積電", "STOCK", "TWSE", "TWD", 0, 2,
            new BigDecimal("1050.00"), "TWSE");

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        redis = mock(StringRedisTemplate.class);
        valueOps = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(valueOps);
        mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        clock = mock(MarketClock.class);
        misProvider = mock(TwseMisProvider.class);
        twelveData = mock(TwelveDataProvider.class);
        candleRepo = mock(CandleRepository.class);
        publisher = mock(RedisQuotePublisher.class);
        chain = new QuoteFallbackChain(redis, mapper, clock, misProvider, twelveData, candleRepo, publisher);
    }

    @Test
    void returnsCachedCloseSnapshotDuringOffHours() throws Exception {
        when(clock.isTwTradingHours()).thenReturn(false);
        Quote closeQ = new Quote("2330.TW", 0, Instant.now(), 1050, 1050, 1050, 0, 0, 0,
                1045, 1055, 1040, 1045, 5, 0.48, 20000, 0, "TWD", "CLOSE", false);
        when(valueOps.get("quote:2330.TW")).thenReturn(mapper.writeValueAsString(closeQ));

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("CLOSE");
        assertThat(res.get().stale()).isFalse();
    }

    @Test
    void fallsBackToStaleCacheWhenMisFailsDuringTradingHours() throws Exception {
        when(clock.isTwTradingHours()).thenReturn(true);
        Quote oldCached = new Quote("2330.TW", 1, Instant.now().minusSeconds(120), 1048, 1048, 1048, 0, 0, 0,
                1045, 1050, 1040, 1045, 3, 0.29, 10000, 0, "TWD", "CLOSE", false);
        when(valueOps.get("quote:2330.TW")).thenReturn(mapper.writeValueAsString(oldCached));
        when(misProvider.fetchBatch(any())).thenReturn(new MisBatchResult(Map.of(), Map.of()));

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("CACHE");
        assertThat(res.get().stale()).isTrue();
        assertThat(res.get().price()).isEqualTo(1048.0);
    }

    @Test
    void fallsBackToDbCandleWhenRedisAndMisEmpty() {
        when(clock.isTwTradingHours()).thenReturn(false);
        when(valueOps.get("quote:2330.TW")).thenReturn(null);
        Instant ts = Instant.parse("2026-11-28T00:00:00Z");
        when(candleRepo.findBefore(eq("2330.TW"), eq(Interval.D1), any(), anyInt()))
                .thenReturn(List.of(new Candle(ts.getEpochSecond(), ts, 1040, 1060, 1035, 1055, 30000)));

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("DB");
        assertThat(res.get().stale()).isTrue();
        assertThat(res.get().price()).isEqualTo(1055.0);
    }

    @Test
    void fallsBackToBasePriceWhenNoOtherSourceAvailable() {
        when(clock.isTwTradingHours()).thenReturn(false);
        when(valueOps.get("quote:2330.TW")).thenReturn(null);
        when(candleRepo.findBefore(eq("2330.TW"), eq(Interval.D1), any(), anyInt())).thenReturn(List.of());

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("DB");
        assertThat(res.get().stale()).isTrue();
        assertThat(res.get().price()).isEqualTo(1050.0);
    }
}
