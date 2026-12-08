package com.pulsetrade.repo;

import com.pulsetrade.model.Models.Stock;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class StockRepository {
    private final JdbcTemplate jdbc;

    public StockRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static final String SELECT =
            "SELECT symbol, name, type, exchange, currency, shares_outstanding, price_scale, base_price, market FROM stocks";

    public List<Stock> findAll() {
        return jdbc.query(SELECT + " ORDER BY symbol", (rs, i) -> map(rs));
    }

    public Optional<Stock> findBySymbol(String symbol) {
        return jdbc.query(SELECT + " WHERE symbol = ?", (rs, i) -> map(rs), symbol).stream().findFirst();
    }

    public void upsertBatch(List<Stock> stocks) {
        if (stocks == null || stocks.isEmpty()) {
            return;
        }
        jdbc.batchUpdate(
                "INSERT INTO stocks (symbol, name, type, exchange, currency, shares_outstanding, base_price, price_scale, market) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) "
                        + "ON CONFLICT (symbol) DO UPDATE SET "
                        + "name = EXCLUDED.name, "
                        + "type = EXCLUDED.type, "
                        + "exchange = EXCLUDED.exchange, "
                        + "currency = EXCLUDED.currency, "
                        + "base_price = CASE WHEN EXCLUDED.base_price > 0 THEN EXCLUDED.base_price ELSE stocks.base_price END, "
                        + "price_scale = EXCLUDED.price_scale, "
                        + "market = EXCLUDED.market",
                stocks, 500, (ps, s) -> {
                    ps.setString(1, s.symbol());
                    ps.setString(2, s.name());
                    ps.setString(3, s.type());
                    ps.setString(4, s.exchange());
                    ps.setString(5, s.currency());
                    ps.setLong(6, Math.max(0L, s.sharesOutstanding()));
                    ps.setBigDecimal(7, s.basePrice() != null ? s.basePrice() : BigDecimal.ZERO);
                    ps.setInt(8, s.priceScale());
                    ps.setString(9, s.market());
                });
    }

    private static Stock map(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Stock(rs.getString("symbol"), rs.getString("name"), rs.getString("type"),
                rs.getString("exchange"), rs.getString("currency"), rs.getLong("shares_outstanding"),
                rs.getInt("price_scale"), rs.getBigDecimal("base_price"), rs.getString("market"));
    }
}
