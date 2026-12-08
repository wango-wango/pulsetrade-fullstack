package com.pulsetrade.market;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TwelveDataProvider;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.repo.CandleRepository;
import com.pulsetrade.service.QuoteService;
import com.pulsetrade.stream.RedisQuotePublisher;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * Resolves a {@link Quote} for any stock using the Phase 4A fallback chain:
 * Redis snapshot -> live TWSE MIS (during TW trading hours) -> stale Redis cache ->
 * latest DB daily candle -> TwelveData/Yahoo (for US/INDEX) -> stock basePrice fallback.
 * Never returns null if any price/basePrice exists.
 */
@Service
public class QuoteFallbackChain {
    private static final Logger log = LoggerFactory.getLogger(QuoteFallbackChain.class);

    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final MarketClock clock;
    private final TwseMisProvider misProvider;
    private final TwelveDataProvider twelveData;
    private final CandleRepository candleRepo;
    private final RedisQuotePublisher publisher;

    public QuoteFallbackChain(StringRedisTemplate redis,
                              ObjectMapper mapper,
                              MarketClock clock,
                              TwseMisProvider misProvider,
                              TwelveDataProvider twelveData,
                              CandleRepository candleRepo,
                              RedisQuotePublisher publisher) {
        this.redis = redis;
        this.mapper = mapper;
        this.clock = clock;
        this.misProvider = misProvider;
        this.twelveData = twelveData;
        this.candleRepo = candleRepo;
        this.publisher = publisher;
    }

    public Optional<Quote> resolve(Stock stock) {
        if (stock == null) {
            return Optional.empty();
        }
        Quote cached = readRedis(stock.symbol());
        boolean isTw = "TWSE".equalsIgnoreCase(stock.market()) || "TPEX".equalsIgnoreCase(stock.market());

        // 1. Fresh Redis hit (or off-hours CLOSE snapshot)
        if (cached != null) {
            if (!isTw || !clock.isTwTradingHours()) {
                return Optional.of(cached);
            }
            if ("LIVE".equals(cached.source())
                    && cached.timestamp() != null
                    && cached.timestamp().isAfter(Instant.now().minusSeconds(30))) {
                return Optional.of(cached);
            }
        }

        // 2. Live TWSE MIS during Taiwan trading hours
        if (isTw && clock.isTwTradingHours()) {
            var mis = misProvider.fetchBatch(List.of(stock));
            Quote live = mis.quotes().get(stock.symbol());
            if (live != null) {
                if (publisher != null) {
                    publisher.publish(live);
                }
                return Optional.of(live);
            }
            // MIS failed or returned empty -> return cached marked stale
            if (cached != null) {
                return Optional.of(markStale(cached, "CACHE"));
            }
        }

        // 3. US / INDEX -> try TwelveData / Yahoo
        if (!isTw) {
            Optional<Quote> ext = twelveData.fetchQuote(stock);
            if (ext.isPresent()) {
                if (publisher != null) {
                    publisher.storeSnapshot(ext.get(), Duration.ofMinutes(5));
                }
                return ext;
            }
        }

        // 4. Latest DB daily candle
        if (candleRepo != null) {
            try {
                List<Candle> latest = candleRepo.findBefore(stock.symbol(), Interval.D1,
                        Instant.now().plusSeconds(86400), 1);
                if (!latest.isEmpty()) {
                    Candle c = latest.get(0);
                    double price = c.close();
                    double change = price - c.open();
                    double changePct = c.open() > 0 ? Math.round(change / c.open() * 10000.0) / 100.0 : 0.0;
                    Quote dbQuote = new Quote(stock.symbol(), 0L, c.timestamp(), price, price, price, 0.0, 0, 0,
                            c.open(), c.high(), c.low(), c.open(), change, changePct, c.volume(), 0L,
                            stock.currency(), "DB", true);
                    return Optional.of(dbQuote);
                }
            } catch (RuntimeException e) {
                log.debug("DB candle fallback failed for {}: {}", stock.symbol(), e.toString());
            }
        }

        // 5. Fallback to cached if any
        if (cached != null) {
            return Optional.of(markStale(cached, "CACHE"));
        }

        // 6. Final fallback: stock.basePrice
        if (stock.basePrice() != null && stock.basePrice().doubleValue() > 0) {
            double bp = stock.basePrice().doubleValue();
            return Optional.of(new Quote(stock.symbol(), 0L, Instant.now(), bp, bp, bp, 0.0, 0, 0,
                    bp, bp, bp, bp, 0.0, 0.0, 0L, 0L, stock.currency(), "DB", true));
        }
        return Optional.empty();
    }

    private Quote readRedis(String symbol) {
        if (redis == null) {
            return null;
        }
        try {
            String json = redis.opsForValue().get(QuoteService.KEY_PREFIX + symbol);
            if (json == null) {
                return null;
            }
            return mapper.readValue(json, Quote.class);
        } catch (Exception e) {
            log.debug("Redis read failed for {}: {}", symbol, e.toString());
            return null;
        }
    }

    private static Quote markStale(Quote q, String source) {
        return new Quote(q.symbol(), q.seq(), q.timestamp(), q.price(), q.bid(), q.ask(), q.spread(),
                q.bidSize(), q.askSize(), q.open(), q.high(), q.low(), q.prevClose(), q.change(),
                q.changePercent(), q.volume(), q.marketCap(), q.currency(), source, true);
    }
}
