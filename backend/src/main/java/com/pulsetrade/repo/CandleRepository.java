package com.pulsetrade.repo;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class CandleRepository {
    private static final String COLS = "ts, open, high, low, close, volume";
    private final JdbcTemplate jdbc;

    public CandleRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Newest {@code limit} candles with {@code ts < to}, returned in ascending order. */
    public List<Candle> findBefore(String symbol, Interval iv, Instant to, int limit) {
        List<Candle> rows = new ArrayList<>(jdbc.query(
                "SELECT " + COLS + " FROM candles WHERE symbol = ? AND timeframe = ? AND ts < ? "
                        + "ORDER BY ts DESC LIMIT ?",
                (rs, i) -> map(rs), symbol, iv.code(), Timestamp.from(to), limit));
        Collections.reverse(rows);
        return rows;
    }

    public Optional<Candle> find(String symbol, Interval iv, Instant ts) {
        return jdbc.query("SELECT " + COLS + " FROM candles WHERE symbol = ? AND timeframe = ? AND ts = ?",
                (rs, i) -> map(rs), symbol, iv.code(), Timestamp.from(ts)).stream().findFirst();
    }

    public long count(String symbol, Interval iv) {
        Long n = jdbc.queryForObject("SELECT count(*) FROM candles WHERE symbol = ? AND timeframe = ?",
                Long.class, symbol, iv.code());
        return n == null ? 0 : n;
    }

    public void upsert(String symbol, Interval iv, Candle c) {
        jdbc.update("INSERT INTO candles (symbol, timeframe, ts, open, high, low, close, volume) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?) "
                        + "ON CONFLICT (symbol, timeframe, ts) DO UPDATE SET open = EXCLUDED.open, "
                        + "high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close, "
                        + "volume = EXCLUDED.volume",
                symbol, iv.code(), Timestamp.from(c.timestamp()), BigDecimal.valueOf(c.open()),
                BigDecimal.valueOf(c.high()), BigDecimal.valueOf(c.low()), BigDecimal.valueOf(c.close()),
                c.volume());
    }

    public void insertBatchIgnoreConflicts(String symbol, Interval iv, List<Candle> rows) {
        jdbc.batchUpdate("INSERT INTO candles (symbol, timeframe, ts, open, high, low, close, volume) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (symbol, timeframe, ts) DO NOTHING",
                rows, 1000, (ps, c) -> {
                    ps.setString(1, symbol);
                    ps.setString(2, iv.code());
                    ps.setTimestamp(3, Timestamp.from(c.timestamp()));
                    ps.setBigDecimal(4, BigDecimal.valueOf(c.open()));
                    ps.setBigDecimal(5, BigDecimal.valueOf(c.high()));
                    ps.setBigDecimal(6, BigDecimal.valueOf(c.low()));
                    ps.setBigDecimal(7, BigDecimal.valueOf(c.close()));
                    ps.setLong(8, c.volume());
                });
    }

    private static Candle map(java.sql.ResultSet rs) throws java.sql.SQLException {
        Instant ts = rs.getTimestamp("ts").toInstant();
        return new Candle(ts.getEpochSecond(), ts, rs.getBigDecimal("open").doubleValue(),
                rs.getBigDecimal("high").doubleValue(), rs.getBigDecimal("low").doubleValue(),
                rs.getBigDecimal("close").doubleValue(), rs.getLong("volume"));
    }
}
