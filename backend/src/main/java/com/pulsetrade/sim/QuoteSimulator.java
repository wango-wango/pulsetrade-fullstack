package com.pulsetrade.sim;

import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.service.StockService;
import com.pulsetrade.stream.CandleAggregator;
import com.pulsetrade.stream.RedisQuotePublisher;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Generates one GBM tick per symbol per interval, with bid/ask, day OHLC and cumulative volume. */
@Component
@ConditionalOnProperty(name = "pulsetrade.mode", havingValue = "simulator")
public class QuoteSimulator {
    private static final Logger log = LoggerFactory.getLogger(QuoteSimulator.class);
    /** Per-tick volatility (stylised, deliberately larger than real tick volatility so the UI is lively). */
    static final double TICK_VOL = 0.0008;
    /** Pull toward base price per tick (log-distance fraction) to keep prices anchored. */
    static final double REVERSION = 0.0005;

    private final StockService stocks;
    private final CandleAggregator aggregator;
    private final RedisQuotePublisher publisher;
    private final Map<String, State> states = new ConcurrentHashMap<>();

    public QuoteSimulator(StockService stocks, CandleAggregator aggregator, RedisQuotePublisher publisher) {
        this.stocks = stocks;
        this.aggregator = aggregator;
        this.publisher = publisher;
    }

    private static final class State {
        long seq;
        double price;
        double open;
        double high;
        double low;
        double prevClose;
        long volume;
    }

    @Scheduled(fixedDelayString = "${pulsetrade.simulator.tick-interval-ms:1000}",
            initialDelayString = "${pulsetrade.simulator.initial-delay-ms:2000}")
    public void tick() {
        Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        for (Stock stock : stocks.list()) {
            try {
                State prev = states.get(stock.symbol());
                long before = prev == null ? -1 : prev.volume;
                Quote q = next(stock, now);
                long delta = before < 0 ? 0 : Math.max(0, q.volume() - before);
                aggregator.apply(q.symbol(), q.timestamp(), q.price(), delta);
                publisher.publish(q);
            } catch (RuntimeException e) {
                log.warn("Tick failed for {}: {}", stock.symbol(), e.toString());
            }
        }
    }

    /** Advances the symbol by one step and returns the resulting quote. */
    public Quote next(Stock stock, Instant ts) {
        ThreadLocalRandom rnd = ThreadLocalRandom.current();
        int scale = stock.priceScale();
        double base = stock.basePrice().doubleValue();
        State s = states.computeIfAbsent(stock.symbol(), k -> {
            State n = new State();
            n.price = base;
            n.open = base;
            n.high = base;
            n.low = base;
            n.prevClose = base;
            n.volume = 1_000_000L + rnd.nextLong(4_000_000L);
            return n;
        });

        double vol = "ETF".equals(stock.type()) ? TICK_VOL * 0.5 : TICK_VOL;
        double drift = REVERSION * Math.log(base / s.price);
        s.price = Math.max(Math.pow(10, -scale), Gbm.step(s.price, drift, vol, rnd.nextGaussian()));
        s.seq++;
        s.volume += 100L * (1 + rnd.nextInt(50));

        double price = Gbm.round(s.price, scale);
        s.high = Math.max(s.high, price);
        s.low = Math.min(s.low, price);

        double tick = Math.pow(10, -scale);
        long spreadTicks = Math.max(1, Math.round(price * 0.0002 / tick));
        double spread = Gbm.round(spreadTicks * tick, scale);
        double bid = Gbm.round(price - (spreadTicks / 2) * tick, scale);
        double ask = Gbm.round(bid + spread, scale);
        double change = Gbm.round(price - s.prevClose, scale);
        double changePct = Gbm.round(change / s.prevClose * 100, 2);

        return new Quote(stock.symbol(), s.seq, ts, price, bid, ask, spread,
                100 * (1 + rnd.nextInt(9)), 100 * (1 + rnd.nextInt(9)),
                Gbm.round(s.open, scale), s.high, s.low, Gbm.round(s.prevClose, scale),
                change, changePct, s.volume, Math.round(price * stock.sharesOutstanding()), stock.currency());
    }
}
