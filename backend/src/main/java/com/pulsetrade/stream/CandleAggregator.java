package com.pulsetrade.stream;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.CandleUpdate;
import com.pulsetrade.repo.CandleRepository;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

/**
 * Folds ticks into the in-progress candle per (symbol, interval), pushes {@code CandleUpdate}s and upserts the
 * closed candle on bucket rollover.
 */
@Component
public class CandleAggregator {
    private static final Logger log = LoggerFactory.getLogger(CandleAggregator.class);

    private static final class Bar {
        final long bucket;
        double open;
        double high;
        double low;
        double close;
        long volume;

        Bar(long bucket, double price) {
            this.bucket = bucket;
            this.open = price;
            this.high = price;
            this.low = price;
            this.close = price;
        }
    }

    private final CandleRepository repo;
    private final SimpMessagingTemplate template;
    private final Map<String, Bar> bars = new HashMap<>();

    public CandleAggregator(CandleRepository repo, SimpMessagingTemplate template) {
        this.repo = repo;
        this.template = template;
    }

    public synchronized void apply(String symbol, Instant ts, double price, long volumeDelta) {
        for (Interval iv : Interval.values()) {
            applyOne(symbol, iv, ts, price, volumeDelta);
        }
    }

    private void applyOne(String symbol, Interval iv, Instant ts, double price, long volumeDelta) {
        String key = symbol + '|' + iv.code();
        long bucket = iv.bucketStart(ts);
        Bar bar = bars.get(key);
        if (bar != null && bar.bucket != bucket) {
            if (bucket < bar.bucket) {
                return; // late tick for an already-closed bucket
            }
            send(symbol, iv, bar, true);
            persist(symbol, iv, bar);
            bar = null;
        }
        if (bar == null) {
            bar = load(symbol, iv, bucket, price);
            bars.put(key, bar);
        }
        bar.high = Math.max(bar.high, price);
        bar.low = Math.min(bar.low, price);
        bar.close = price;
        bar.volume += volumeDelta;
        send(symbol, iv, bar, false);
    }

    /** Resumes a partially persisted bucket (e.g. after restart) if one exists. */
    private Bar load(String symbol, Interval iv, long bucket, double price) {
        try {
            var existing = repo.find(symbol, iv, Instant.ofEpochSecond(bucket));
            if (existing != null && existing.isPresent()) {
                Candle c = existing.get();
                Bar b = new Bar(bucket, c.open());
                b.high = c.high();
                b.low = c.low();
                b.close = c.close();
                b.volume = c.volume();
                return b;
            }
        } catch (RuntimeException e) {
            log.warn("Could not load candle {} {}: {}", symbol, iv.code(), e.toString());
        }
        return new Bar(bucket, price);
    }

    private void persist(String symbol, Interval iv, Bar b) {
        try {
            Instant ts = Instant.ofEpochSecond(b.bucket);
            repo.upsert(symbol, iv, new Candle(b.bucket, ts, b.open, b.high, b.low, b.close, b.volume));
        } catch (RuntimeException e) {
            log.warn("Could not persist candle {} {}: {}", symbol, iv.code(), e.toString());
        }
    }

    private void send(String symbol, Interval iv, Bar b, boolean closed) {
        template.convertAndSend("/topic/candles/" + symbol + "/" + iv.code(),
                new CandleUpdate(symbol, iv.code(), b.bucket, b.open, b.high, b.low, b.close, b.volume, closed));
    }
}
