package com.pulsetrade.repo;

import com.pulsetrade.model.Models.WatchlistItem;
import java.sql.Timestamp;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class WatchlistRepository {
    public record WatchlistRow(UUID id, String name) {}

    private final JdbcTemplate jdbc;

    public WatchlistRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<WatchlistRow> findAllByUser(UUID userId) {
        return jdbc.query("SELECT id, name FROM watchlists WHERE user_id = ? ORDER BY created_at, id",
                (rs, i) -> new WatchlistRow(rs.getObject("id", UUID.class), rs.getString("name")), userId);
    }

    public Optional<String> findName(UUID id) {
        return jdbc.query("SELECT name FROM watchlists WHERE id = ?", (rs, i) -> rs.getString(1), id)
                .stream().findFirst();
    }

    public Optional<WatchlistRow> create(UUID userId, String name) {
        return jdbc.query(
                "INSERT INTO watchlists (user_id, name) VALUES (?, ?) "
                        + "ON CONFLICT (user_id, name) DO NOTHING RETURNING id, name",
                (rs, i) -> new WatchlistRow(rs.getObject("id", UUID.class), rs.getString("name")),
                userId, name).stream().findFirst();
    }

    public boolean rename(UUID id, String name) {
        return jdbc.update("UPDATE watchlists SET name = ? WHERE id = ?", name, id) > 0;
    }

    public boolean deleteWatchlist(UUID id) {
        return jdbc.update("DELETE FROM watchlists WHERE id = ?", id) > 0;
    }

    public List<WatchlistItem> findItems(UUID id) {
        return jdbc.query("SELECT symbol, position, added_at FROM watchlist_items WHERE watchlist_id = ? "
                + "ORDER BY position, symbol", (rs, i) -> map(rs), id);
    }

    public Set<String> findAllWatchedSymbols() {
        return new LinkedHashSet<>(jdbc.query(
                "SELECT DISTINCT symbol FROM watchlist_items ORDER BY symbol",
                (rs, i) -> rs.getString(1)));
    }

    /** Appends the symbol; empty result means it was already present. */
    public Optional<WatchlistItem> insert(UUID id, String symbol) {
        return jdbc.query("INSERT INTO watchlist_items (watchlist_id, symbol, position) VALUES (?, ?, "
                        + "COALESCE((SELECT MAX(position) + 1 FROM watchlist_items WHERE watchlist_id = ?), 0)) "
                        + "ON CONFLICT DO NOTHING RETURNING symbol, position, added_at",
                (rs, i) -> map(rs), id, symbol, id).stream().findFirst();
    }

    public boolean delete(UUID id, String symbol) {
        return jdbc.update("DELETE FROM watchlist_items WHERE watchlist_id = ? AND symbol = ?", id, symbol) > 0;
    }

    private static WatchlistItem map(java.sql.ResultSet rs) throws java.sql.SQLException {
        Timestamp ts = rs.getTimestamp("added_at");
        return new WatchlistItem(rs.getString("symbol"), rs.getInt("position"), ts.toInstant());
    }
}
