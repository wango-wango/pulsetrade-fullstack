package com.pulsetrade.provider;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Per-hour token-bucket rate limiter backed by {@code provider_quota} table and in-memory state.
 * Supports cooldowns on HTTP 402/429 responses.
 */
@Service
public class ProviderQuotaService {
    private static final Logger log = LoggerFactory.getLogger(ProviderQuotaService.class);

    private static final class WindowState {
        Instant windowStart;
        int used;
        Instant cooldownUntil;

        WindowState(Instant windowStart, int used) {
            this.windowStart = windowStart;
            this.used = used;
        }
    }

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final Map<String, WindowState> states = new ConcurrentHashMap<>();

    @Autowired
    public ProviderQuotaService(JdbcTemplate jdbc) {
        this(jdbc, Clock.systemUTC());
    }

    ProviderQuotaService(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    public boolean tryConsume(String provider, int limitPerHour) {
        if (limitPerHour <= 0) {
            return false;
        }
        Instant now = clock.instant();
        WindowState st = states.computeIfAbsent(provider, p -> loadFromDb(p, now));
        synchronized (st) {
            if (st.cooldownUntil != null && now.isBefore(st.cooldownUntil)) {
                return false;
            }
            if (st.windowStart.plus(1, ChronoUnit.HOURS).isBefore(now)
                    || st.windowStart.plus(1, ChronoUnit.HOURS).equals(now)) {
                st.windowStart = now.truncatedTo(ChronoUnit.MINUTES);
                st.used = 0;
                st.cooldownUntil = null;
            }
            if (st.used >= limitPerHour) {
                return false;
            }
            st.used++;
            persistBestEffort(provider, st.windowStart, st.used);
            return true;
        }
    }

    public void markExhausted(String provider, Duration cooldown) {
        Instant now = clock.instant();
        WindowState st = states.computeIfAbsent(provider, p -> loadFromDb(p, now));
        synchronized (st) {
            st.cooldownUntil = now.plus(cooldown);
            log.warn("Provider '{}' marked exhausted; cooling down until {}", provider, st.cooldownUntil);
        }
    }

    public int remaining(String provider, int limitPerHour) {
        Instant now = clock.instant();
        WindowState st = states.computeIfAbsent(provider, p -> loadFromDb(p, now));
        synchronized (st) {
            if (st.cooldownUntil != null && now.isBefore(st.cooldownUntil)) {
                return 0;
            }
            if (st.windowStart.plus(1, ChronoUnit.HOURS).isBefore(now)) {
                return limitPerHour;
            }
            return Math.max(0, limitPerHour - st.used);
        }
    }

    private WindowState loadFromDb(String provider, Instant now) {
        if (jdbc == null) {
            return new WindowState(now.truncatedTo(ChronoUnit.MINUTES), 0);
        }
        try {
            var rows = jdbc.query(
                    "SELECT window_start, used FROM provider_quota WHERE provider = ?",
                    (rs, i) -> new WindowState(rs.getTimestamp("window_start").toInstant(), rs.getInt("used")),
                    provider);
            if (!rows.isEmpty()) {
                return rows.get(0);
            }
        } catch (RuntimeException e) {
            log.debug("Could not load quota for {}: {}", provider, e.toString());
        }
        return new WindowState(now.truncatedTo(ChronoUnit.MINUTES), 0);
    }

    private void persistBestEffort(String provider, Instant windowStart, int used) {
        if (jdbc == null) {
            return;
        }
        try {
            jdbc.update(
                    "INSERT INTO provider_quota (provider, window_start, used) VALUES (?, ?, ?) "
                            + "ON CONFLICT (provider) DO UPDATE SET window_start = EXCLUDED.window_start, used = EXCLUDED.used",
                    provider, Timestamp.from(windowStart), used);
        } catch (RuntimeException e) {
            log.debug("Could not persist quota for {}: {}", provider, e.toString());
        }
    }
}
