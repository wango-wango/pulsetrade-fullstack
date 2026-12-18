package com.pulsetrade.repo;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class TradeRepository {
    public record TradeRow(long id, UUID userId, String symbol, String side, long quantity,
                           double price, double fee, double tax, Instant tradedAt, String note) {}

    private final JdbcTemplate jdbc;

    public TradeRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<String> findDistinctSymbols() {
        return jdbc.queryForList("SELECT DISTINCT symbol FROM trades ORDER BY symbol", String.class);
    }

    public List<String> findDistinctSymbolsByUser(UUID userId) {
        return jdbc.queryForList(
                "SELECT DISTINCT symbol FROM trades WHERE user_id = ? ORDER BY symbol",
                String.class, userId);
    }

    public List<TradeRow> findAllByUserDesc(UUID userId) {
        return jdbc.query(
                "SELECT id, user_id, symbol, side, quantity, price, fee, tax, traded_at, note "
                        + "FROM trades WHERE user_id = ? ORDER BY traded_at DESC, id DESC",
                (rs, i) -> map(rs), userId);
    }

    public List<TradeRow> findAllByUserAsc(UUID userId) {
        return jdbc.query(
                "SELECT id, user_id, symbol, side, quantity, price, fee, tax, traded_at, note "
                        + "FROM trades WHERE user_id = ? ORDER BY traded_at ASC, id ASC",
                (rs, i) -> map(rs), userId);
    }

    public List<TradeRow> findByUserAndSymbolAsc(UUID userId, String symbol) {
        return jdbc.query(
                "SELECT id, user_id, symbol, side, quantity, price, fee, tax, traded_at, note "
                        + "FROM trades WHERE user_id = ? AND symbol = ? ORDER BY traded_at ASC, id ASC",
                (rs, i) -> map(rs), userId, symbol);
    }

    public Optional<TradeRow> findByIdAndUser(long id, UUID userId) {
        List<TradeRow> rows = jdbc.query(
                "SELECT id, user_id, symbol, side, quantity, price, fee, tax, traded_at, note "
                        + "FROM trades WHERE id = ? AND user_id = ?",
                (rs, i) -> map(rs), id, userId);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public TradeRow insert(UUID userId, String symbol, String side, long quantity,
                           double price, double fee, double tax, Instant tradedAt, String note) {
        return jdbc.queryForObject(
                "INSERT INTO trades (user_id, symbol, side, quantity, price, fee, tax, traded_at, note) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) "
                        + "RETURNING id, user_id, symbol, side, quantity, price, fee, tax, traded_at, note",
                (rs, i) -> map(rs),
                userId, symbol, side, quantity,
                BigDecimal.valueOf(price), BigDecimal.valueOf(fee), BigDecimal.valueOf(tax),
                Timestamp.from(tradedAt), note);
    }

    public Optional<TradeRow> update(long id, UUID userId, String symbol, String side, long quantity,
                                     double price, double fee, double tax, Instant tradedAt, String note) {
        List<TradeRow> rows = jdbc.query(
                "UPDATE trades SET symbol = ?, side = ?, quantity = ?, price = ?, fee = ?, tax = ?, traded_at = ?, note = ? "
                        + "WHERE id = ? AND user_id = ? "
                        + "RETURNING id, user_id, symbol, side, quantity, price, fee, tax, traded_at, note",
                (rs, i) -> map(rs),
                symbol, side, quantity,
                BigDecimal.valueOf(price), BigDecimal.valueOf(fee), BigDecimal.valueOf(tax),
                Timestamp.from(tradedAt), note, id, userId);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public boolean deleteByIdAndUser(long id, UUID userId) {
        return jdbc.update("DELETE FROM trades WHERE id = ? AND user_id = ?", id, userId) > 0;
    }

    private static TradeRow map(ResultSet rs) throws SQLException {
        Timestamp ts = rs.getTimestamp("traded_at");
        return new TradeRow(
                rs.getLong("id"),
                rs.getObject("user_id", UUID.class),
                rs.getString("symbol"),
                rs.getString("side"),
                rs.getLong("quantity"),
                rs.getBigDecimal("price").doubleValue(),
                rs.getBigDecimal("fee").doubleValue(),
                rs.getBigDecimal("tax").doubleValue(),
                ts.toInstant(),
                rs.getString("note")
        );
    }
}
