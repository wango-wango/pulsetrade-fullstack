package com.pulsetrade.market;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.pulsetrade.model.Models.Quote;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.data.redis.core.SetOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

class QuoteCacheTest {
    private StringRedisTemplate redis;
    private ValueOperations<String, String> valueOps;
    private SetOperations<String, String> setOps;
    private ObjectMapper mapper;
    private Instant now;
    private QuoteCache cache;

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        redis = mock(StringRedisTemplate.class);
        valueOps = mock(ValueOperations.class);
        setOps = mock(SetOperations.class);
        when(redis.opsForValue()).thenReturn(valueOps);
        when(redis.opsForSet()).thenReturn(setOps);
        mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        now = Instant.parse("2026-12-16T02:00:00Z");
        cache = new QuoteCache(redis, mapper, Clock.fixed(now, ZoneOffset.UTC));
    }

    @Test
    void assignsExpectedTtlBySourceAndStoresQuoteInRedis() {
        assertThat(QuoteCache.ttlForSource("LIVE")).isEqualTo(Duration.ofMinutes(5));
        assertThat(QuoteCache.ttlForSource("REF")).isEqualTo(Duration.ofMinutes(5));
        assertThat(QuoteCache.ttlForSource("CACHE")).isEqualTo(Duration.ofMinutes(5));
        assertThat(QuoteCache.ttlForSource("CLOSE")).isEqualTo(Duration.ofHours(24));
        assertThat(QuoteCache.ttlForSource("DB")).isEqualTo(Duration.ofHours(24));
        assertThat(QuoteCache.ttlForSource("SIM")).isEqualTo(Duration.ofSeconds(60));

        Quote live = sampleQuote("2330.TW", "LIVE", now);
        cache.put(live);
        verify(valueOps).set(eq("quote:2330.TW"), anyString(), eq(Duration.ofMinutes(5)));
        verify(setOps).add("quote:index", "2330.TW");

        Quote close = sampleQuote("6488.TWO", "CLOSE", now);
        cache.put(close);
        verify(valueOps).set(eq("quote:6488.TWO"), anyString(), eq(Duration.ofHours(24)));
    }

    @Test
    void readsDeserializedQuoteAndHandlesRedisErrorsWithoutThrowing() throws Exception {
        Quote stored = sampleQuote("2330.TW", "LIVE", now.minusSeconds(10));
        when(valueOps.get("quote:2330.TW")).thenReturn(mapper.writeValueAsString(stored));

        Optional<Quote> got = cache.get("2330.TW");
        assertThat(got).isPresent();
        assertThat(got.get().price()).isEqualTo(1060.0);
        assertThat(cache.isFreshLive(got.get())).isTrue();

        Quote staleLive = sampleQuote("2330.TW", "LIVE", now.minusSeconds(45));
        assertThat(cache.isFreshLive(staleLive)).isFalse();

        when(valueOps.get("quote:9999.TW")).thenThrow(new QueryTimeoutException("redis timeout"));
        assertThat(cache.get("9999.TW")).isEmpty();

        doThrow(new QueryTimeoutException("redis write error"))
                .when(valueOps).set(anyString(), anyString(), any(Duration.class));
        cache.put(stored); // must not throw
    }

    private static Quote sampleQuote(String symbol, String source, Instant ts) {
        return new Quote(symbol, 1L, ts, 1060.0, 1055.0, 1060.0, 5.0, 10, 20,
                1055.0, 1065.0, 1050.0, 1050.0, 10.0, 0.95, 10000L, 0L, "TWD", source, false);
    }
}
