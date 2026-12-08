package com.pulsetrade.model;

import java.time.Instant;
import java.util.Optional;

/** Supported candle intervals; {@code code} is both the API value and the {@code candles.timeframe} value. */
public enum Interval {
    M15("15m", 900),
    H1("1H", 3600),
    D1("1D", 86400);

    private final String code;
    private final long seconds;

    Interval(String code, long seconds) {
        this.code = code;
        this.seconds = seconds;
    }

    public String code() {
        return code;
    }

    public long seconds() {
        return seconds;
    }

    /** Start of the UTC bucket containing {@code t}, as epoch seconds. */
    public long bucketStart(Instant t) {
        long s = t.getEpochSecond();
        return s - Math.floorMod(s, seconds);
    }

    public static Optional<Interval> fromCode(String code) {
        for (Interval i : values()) {
            if (i.code.equals(code)) {
                return Optional.of(i);
            }
        }
        return Optional.empty();
    }
}
