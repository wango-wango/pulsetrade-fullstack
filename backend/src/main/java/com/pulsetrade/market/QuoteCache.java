package com.pulsetrade.market;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.service.QuoteService;
import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Centralized, testable Redis cache for {@link Quote} snapshots with source-based TTL rules
 * and graceful degradation when Redis is unavailable.
 */
@Component
public class QuoteCache {
    public static final Duration LIVE_TTL = Duration.ofMinutes(5);
    public static final Duration CLOSE_TTL = Duration.ofHours(24);
    public static final Duration DEFAULT_TTL = Duration.ofSeconds(60);
    public static final Duration LIVE_FRESHNESS_WINDOW = Duration.ofSeconds(30);

    private static final Logger log = LoggerFactory.getLogger(QuoteCache.class);

    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final Clock clock;

    @Autowired
    public QuoteCache(StringRedisTemplate redis, ObjectMapper mapper) {
        this(redis, mapper, Clock.systemUTC());
    }

    QuoteCache(StringRedisTemplate redis, ObjectMapper mapper, Clock clock) {
        this.redis = redis;
        this.mapper = mapper;
        this.clock = clock;
    }

    public Optional<Quote> get(String symbol) {
        if (redis == null || symbol == null || symbol.isBlank()) {
            return Optional.empty();
        }
        try {
            String json = redis.opsForValue().get(QuoteService.KEY_PREFIX + symbol);
            if (json == null || json.isBlank()) {
                return Optional.empty();
            }
            return Optional.of(mapper.readValue(json, Quote.class));
        } catch (Exception e) {
            log.warn("QuoteCache read failed for {}: {}", symbol, e.toString());
            return Optional.empty();
        }
    }

    public void put(Quote quote) {
        if (quote == null) {
            return;
        }
        put(quote, ttlForSource(quote.source()));
    }

    public void put(Quote quote, Duration ttl) {
        if (redis == null || quote == null || quote.symbol() == null || quote.symbol().isBlank()) {
            return;
        }
        Duration effectiveTtl = (ttl == null || ttl.isZero() || ttl.isNegative())
                ? ttlForSource(quote.source())
                : ttl;
        try {
            String json = mapper.writeValueAsString(quote);
            redis.opsForValue().set(QuoteService.KEY_PREFIX + quote.symbol(), json, effectiveTtl);
            redis.opsForSet().add(QuoteService.INDEX_KEY, quote.symbol());
        } catch (JsonProcessingException | DataAccessException e) {
            log.warn("QuoteCache write failed for {}: {}", quote.symbol(), e.toString());
        }
    }

    public boolean isFreshLive(Quote quote) {
        if (quote == null || !"LIVE".equals(quote.source()) || quote.timestamp() == null) {
            return false;
        }
        return quote.timestamp().isAfter(clock.instant().minus(LIVE_FRESHNESS_WINDOW));
    }

    public static Duration ttlForSource(String source) {
        if ("CLOSE".equals(source) || "DB".equals(source)) {
            return CLOSE_TTL;
        }
        if ("LIVE".equals(source) || "REF".equals(source) || "CACHE".equals(source)) {
            return LIVE_TTL;
        }
        return DEFAULT_TTL;
    }
}
