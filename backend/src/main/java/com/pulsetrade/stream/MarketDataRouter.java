package com.pulsetrade.stream;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Depth;
import com.pulsetrade.model.Models.DepthLevel;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.service.QuoteService;
import com.pulsetrade.service.StockService;
import com.pulsetrade.sim.DepthGenerator;
import java.time.Clock;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

/**
 * Routes real-time quotes and depth between public/simulated feeds and the Fubon Neo VIP feed
 * with RBAC isolation and a 5-second heartbeat auto-fallback.
 */
@Component
public class MarketDataRouter {
    public static final String VIP_CHANNEL = "channel:quotes:vip";
    public static final String PUBLIC_CHANNEL = "channel:quotes:public";
    public static final String VIP_KEY_PREFIX = "quote:vip:";
    public static final String HEARTBEAT_KEY = "heartbeat:fubon_neo";
    public static final long HEARTBEAT_TIMEOUT_MS = 5_000L;
    private static final long REDIS_CHECK_CACHE_MS = 500L;

    private static final Logger log = LoggerFactory.getLogger(MarketDataRouter.class);

    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final SimpMessagingTemplate template;
    private final QuoteService quoteService;
    private final StockService stocks;
    private final TwseMisProvider misProvider;
    private final DepthGenerator depthGenerator;
    private final Clock clock;

    private volatile long lastVipActivityMs = 0L;
    private volatile Instant lastHeartbeatInstant = null;
    private volatile long lastRedisCheckMs = 0L;
    private volatile boolean cachedRedisHeartbeatAlive = false;
    private final Map<String, Depth> vipDepthCache = new ConcurrentHashMap<>();

    @Autowired
    public MarketDataRouter(StringRedisTemplate redis,
                            ObjectMapper mapper,
                            SimpMessagingTemplate template,
                            QuoteService quoteService,
                            StockService stocks,
                            TwseMisProvider misProvider,
                            DepthGenerator depthGenerator) {
        this(redis, mapper, template, quoteService, stocks, misProvider, depthGenerator, Clock.systemUTC());
    }

    MarketDataRouter(StringRedisTemplate redis,
                     ObjectMapper mapper,
                     SimpMessagingTemplate template,
                     QuoteService quoteService,
                     StockService stocks,
                     TwseMisProvider misProvider,
                     DepthGenerator depthGenerator,
                     Clock clock) {
        this.redis = redis;
        this.mapper = mapper;
        this.template = template;
        this.quoteService = quoteService;
        this.stocks = stocks;
        this.misProvider = misProvider;
        this.depthGenerator = depthGenerator;
        this.clock = clock;
    }

    /**
     * Returns true if a VIP tick arrived within {@link #HEARTBEAT_TIMEOUT_MS} or Redis holds a live
     * {@code heartbeat:fubon_neo} key (checked at most once every 500ms).
     */
    public boolean isFubonAlive() {
        long now = clock.millis();
        long lastActivity = lastVipActivityMs;
        if (lastActivity > 0L && (now - lastActivity) <= HEARTBEAT_TIMEOUT_MS) {
            return true;
        }
        long lastCheck = lastRedisCheckMs;
        if (lastCheck == 0L || (now - lastCheck) >= REDIS_CHECK_CACHE_MS) {
            refreshRedisHeartbeat(now);
        }
        return cachedRedisHeartbeatAlive;
    }

    public Optional<Instant> lastHeartbeat() {
        return Optional.ofNullable(lastHeartbeatInstant);
    }

    public Optional<Depth> getCachedVipDepth(String symbol) {
        return Optional.ofNullable(vipDepthCache.get(symbol));
    }

    /** Handles an incoming tick from {@code channel:quotes:vip} (Fubon Neo sidecar). */
    public void onVipQuote(Quote q, List<DepthLevel> bids, List<DepthLevel> asks) {
        long now = clock.millis();
        lastVipActivityMs = now;
        lastHeartbeatInstant = Instant.ofEpochMilli(now);

        template.convertAndSend("/topic/quotes/vip/" + q.symbol(), q);

        boolean hasBids = bids != null && !bids.isEmpty();
        boolean hasAsks = asks != null && !asks.isEmpty();
        if (hasBids || hasAsks) {
            Instant ts = q.timestamp() != null ? q.timestamp() : Instant.ofEpochMilli(now);
            Depth depth = new Depth(
                    q.symbol(),
                    ts,
                    hasBids ? bids : List.of(),
                    hasAsks ? asks : List.of());
            vipDepthCache.put(q.symbol(), depth);
            template.convertAndSend("/topic/depth/vip/" + q.symbol(), depth);
        }
    }

    /**
     * Handles an incoming tick from {@code channel:quotes:public} (or legacy {@code pulsetrade:quotes}).
     * Always broadcasts to public topics, and seamlessly relays to VIP topics when Fubon Neo is offline.
     */
    public void onPublicQuote(Quote q) {
        template.convertAndSend("/topic/quotes/" + q.symbol(), q);
        Depth depth = resolvePublicDepth(q);
        if (depth != null) {
            template.convertAndSend("/topic/depth/" + q.symbol(), depth);
        }

        if (!isFubonAlive()) {
            template.convertAndSend("/topic/quotes/vip/" + q.symbol(), q);
            if (depth != null) {
                template.convertAndSend("/topic/depth/vip/" + q.symbol(), depth);
            }
        }
    }

    /**
     * Resolves a single quote for REST callers. {@code ROLE_ADMIN} callers receive the VIP Redis snapshot
     * when Fubon Neo is alive, transparently falling back to {@link QuoteService} otherwise.
     */
    public Quote resolveQuote(String symbol, boolean isAdmin) {
        Stock stock = stocks.get(symbol);
        if (isAdmin && isFubonAlive()) {
            try {
                String vipJson = redis.opsForValue().get(VIP_KEY_PREFIX + stock.symbol());
                if (vipJson != null && !vipJson.isBlank()) {
                    return mapper.readValue(vipJson, Quote.class);
                }
            } catch (DataAccessException | JsonProcessingException e) {
                log.warn("Failed to read VIP quote for {}, falling back to public: {}", stock.symbol(), e.toString());
            }
        }
        return quoteService.get(stock.symbol());
    }

    private Depth resolvePublicDepth(Quote q) {
        return stocks.find(q.symbol())
                .map(s -> misProvider.getCachedDepth(q.symbol())
                        .orElseGet(() -> depthGenerator.generate(q, s.priceScale())))
                .orElse(null);
    }

    private void refreshRedisHeartbeat(long now) {
        try {
            String val = redis.opsForValue().get(HEARTBEAT_KEY);
            if (val != null && !val.isBlank()) {
                cachedRedisHeartbeatAlive = true;
                try {
                    lastHeartbeatInstant = Instant.parse(val.trim());
                } catch (DateTimeParseException ignored) {
                    lastHeartbeatInstant = Instant.ofEpochMilli(now);
                }
            } else {
                cachedRedisHeartbeatAlive = false;
            }
        } catch (DataAccessException e) {
            log.debug("Failed to check Fubon Neo heartbeat key: {}", e.toString());
            cachedRedisHeartbeatAlive = false;
        } finally {
            lastRedisCheckMs = now;
        }
    }
}
