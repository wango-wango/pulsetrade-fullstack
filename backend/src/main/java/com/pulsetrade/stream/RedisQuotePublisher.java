package com.pulsetrade.stream;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.service.QuoteService;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/** SET quote:{symbol} (TTL based on source), SADD quote:index, PUBLISH channel:quotes:public. */
@Component
public class RedisQuotePublisher {
    public static final String CHANNEL = MarketDataRouter.PUBLIC_CHANNEL;
    public static final String LEGACY_CHANNEL = "pulsetrade:quotes";
    private static final Logger log = LoggerFactory.getLogger(RedisQuotePublisher.class);

    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;

    public RedisQuotePublisher(StringRedisTemplate redis, ObjectMapper mapper) {
        this.redis = redis;
        this.mapper = mapper;
    }

    public void publish(Quote q) {
        try {
            String json = mapper.writeValueAsString(q);
            Duration ttl = ttlForSource(q.source());
            redis.opsForValue().set(QuoteService.KEY_PREFIX + q.symbol(), json, ttl);
            redis.opsForSet().add(QuoteService.INDEX_KEY, q.symbol());
            redis.convertAndSend(CHANNEL, json);
        } catch (JsonProcessingException | DataAccessException e) {
            log.warn("Failed to publish quote {}: {}", q.symbol(), e.toString());
        }
    }

    /** Writes snapshot to Redis without broadcasting to Pub/Sub (used for bulk off-hours close sync). */
    public void storeSnapshot(Quote q, Duration ttl) {
        try {
            String json = mapper.writeValueAsString(q);
            redis.opsForValue().set(QuoteService.KEY_PREFIX + q.symbol(), json, ttl);
            redis.opsForSet().add(QuoteService.INDEX_KEY, q.symbol());
        } catch (JsonProcessingException | DataAccessException e) {
            log.warn("Failed to store quote snapshot {}: {}", q.symbol(), e.toString());
        }
    }

    static Duration ttlForSource(String source) {
        if ("CLOSE".equals(source) || "DB".equals(source)) {
            return Duration.ofHours(24);
        }
        if ("LIVE".equals(source) || "REF".equals(source) || "CACHE".equals(source)) {
            return Duration.ofMinutes(5);
        }
        return Duration.ofSeconds(60);
    }
}
