package com.pulsetrade.market;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TwelveDataProvider;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.repo.CandleRepository;
import com.pulsetrade.stream.RedisQuotePublisher;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * Resolves a {@link Quote} for any stock using the Phase 4A fallback chain:
 * fresh Redis cache -> live TWSE MIS (during TW trading hours) -> stale Redis cache ->
 * latest DB daily candle -> TwelveData/Yahoo (for US/INDEX) -> stock basePrice fallback.
 * Every fallback downgrade is logged explicitly.
 */
@Service
public class QuoteFallbackChain {
    private static final Logger log = LoggerFactory.getLogger(QuoteFallbackChain.class);

    private final QuoteCache quoteCache;
    private final MarketClock clock;
    private final TwseMisProvider misProvider;
    private final TwelveDataProvider twelveData;
    private final CandleRepository candleRepo;
    private final RedisQuotePublisher publisher;

    @Autowired
    public QuoteFallbackChain(QuoteCache quoteCache,
                              MarketClock clock,
                              TwseMisProvider misProvider,
                              TwelveDataProvider twelveData,
                              CandleRepository candleRepo,
                              RedisQuotePublisher publisher) {
        this.quoteCache = quoteCache;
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
        Quote cached = quoteCache != null ? quoteCache.get(stock.symbol()).orElse(null) : null;
        boolean isTw = "TWSE".equalsIgnoreCase(stock.market()) || "TPEX".equalsIgnoreCase(stock.market());

        // 1. Fresh Redis hit (or off-hours CLOSE snapshot)
        if (cached != null) {
            if (!isTw || !clock.isTwTradingHours()) {
                return Optional.of(cached);
            }
            if (quoteCache.isFreshLive(cached)) {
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
                } else if (quoteCache != null) {
                    quoteCache.put(live);
                }
                return Optional.of(live);
            }
            // MIS failed or returned empty -> downgrade to stale Redis cache
            if (cached != null) {
                log.warn("Quote fallback [{}]: TWSE MIS unavailable during trading hours -> downgraded to stale CACHE (prevSource={}, price={})",
                        stock.symbol(), cached.source(), cached.price());
                return Optional.of(markStale(cached, "CACHE"));
            }
            log.warn("Quote fallback [{}]: TWSE MIS unavailable and Redis cache empty -> trying DB daily candle",
                    stock.symbol());
        }

        // 3. US / INDEX -> try TwelveData / Yahoo
        if (!isTw && twelveData != null) {
            Optional<Quote> ext = twelveData.fetchQuote(stock);
            if (ext.isPresent()) {
                if (publisher != null) {
                    publisher.storeSnapshot(ext.get(), Duration.ofMinutes(5));
                } else if (quoteCache != null) {
                    quoteCache.put(ext.get(), Duration.ofMinutes(5));
                }
                return ext;
            }
            log.warn("Quote fallback [{}]: TwelveData/Yahoo unavailable -> trying DB daily candle", stock.symbol());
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
                    log.warn("Quote fallback [{}]: downgraded to latest DB daily candle (source=DB, stale=true, price={})",
                            stock.symbol(), price);
                    return Optional.of(dbQuote);
                }
            } catch (RuntimeException e) {
                log.warn("Quote fallback [{}]: DB daily candle query failed ({}) -> trying next fallback",
                        stock.symbol(), e.toString());
            }
        }

        // 5. Fallback to cached if any
        if (cached != null) {
            log.warn("Quote fallback [{}]: downgraded to stale CACHE (prevSource={}, price={})",
                    stock.symbol(), cached.source(), cached.price());
            return Optional.of(markStale(cached, "CACHE"));
        }

        // 6. Final fallback: stock.basePrice
        if (stock.basePrice() != null && stock.basePrice().doubleValue() > 0) {
            double bp = stock.basePrice().doubleValue();
            log.warn("Quote fallback [{}]: all live/cache/DB candle sources unavailable -> downgraded to basePrice (source=DB, stale=true, price={})",
                    stock.symbol(), bp);
            return Optional.of(new Quote(stock.symbol(), 0L, Instant.now(), bp, bp, bp, 0.0, 0, 0,
                    bp, bp, bp, bp, 0.0, 0.0, 0L, 0L, stock.currency(), "DB", true));
        }
        log.warn("Quote fallback [{}]: no quote or basePrice available, returning empty", stock.symbol());
        return Optional.empty();
    }

    private static Quote markStale(Quote q, String source) {
        return new Quote(q.symbol(), q.seq(), q.timestamp(), q.price(), q.bid(), q.ask(), q.spread(),
                q.bidSize(), q.askSize(), q.open(), q.high(), q.low(), q.prevClose(), q.change(),
                q.changePercent(), q.volume(), q.marketCap(), q.currency(), source, true);
    }
}
