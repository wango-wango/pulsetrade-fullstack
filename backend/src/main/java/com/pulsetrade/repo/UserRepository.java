package com.pulsetrade.repo;

import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Resolves authenticated usernames to persistent PostgreSQL user IDs. */
@Repository
public class UserRepository {
    private final JdbcTemplate jdbc;

    public UserRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<UUID> findIdByUsername(String username) {
        if (username == null || username.isBlank()) {
            return Optional.empty();
        }
        String normalized = username.trim().toLowerCase(Locale.ROOT);
        List<UUID> ids = jdbc.query(
                "SELECT id FROM users WHERE LOWER(username) = ?",
                (rs, i) -> rs.getObject("id", UUID.class),
                normalized);
        return ids.isEmpty() ? Optional.empty() : Optional.of(ids.get(0));
    }

    /** Returns the user's UUID, creating a row in {@code users} if it does not exist yet. */
    public UUID findOrCreateIdByUsername(String username) {
        if (username == null || username.isBlank()) {
            throw new IllegalArgumentException("username must not be blank");
        }
        String clean = username.trim();
        Optional<UUID> existing = findIdByUsername(clean);
        if (existing.isPresent()) {
            return existing.get();
        }
        String email = clean.toLowerCase(Locale.ROOT) + "@pulsetrade.local";
        jdbc.update(
                "INSERT INTO users (username, email) VALUES (?, ?) ON CONFLICT (username) DO NOTHING",
                clean, email);
        return findIdByUsername(clean)
                .orElseThrow(() -> new IllegalStateException("Failed to resolve user ID for " + clean));
    }
}
