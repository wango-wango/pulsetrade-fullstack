package com.pulsetrade.repo;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.DailyReport;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class DailyReportRepository {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public DailyReportRepository(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    public DailyReport upsert(LocalDate reportDate, String market, String contentMd,
                              Object dataSnapshot, String generatedBy) {
        String snapshotJson;
        try {
            snapshotJson = mapper.writeValueAsString(dataSnapshot);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Failed to serialize report data snapshot", e);
        }

        return jdbc.queryForObject(
                "INSERT INTO daily_reports (report_date, market, content_md, data_snapshot, generated_by) "
                        + "VALUES (?, ?, ?, ?::jsonb, ?) "
                        + "ON CONFLICT (report_date, market) DO UPDATE SET "
                        + "content_md = EXCLUDED.content_md, "
                        + "data_snapshot = EXCLUDED.data_snapshot, "
                        + "generated_by = EXCLUDED.generated_by, "
                        + "created_at = now() "
                        + "RETURNING id, report_date, market, content_md, data_snapshot, generated_by, created_at",
                (rs, i) -> map(rs),
                Date.valueOf(reportDate), market, contentMd, snapshotJson, generatedBy);
    }

    public Optional<DailyReport> findLatest(String market) {
        return jdbc.query(
                "SELECT id, report_date, market, content_md, data_snapshot, generated_by, created_at "
                        + "FROM daily_reports WHERE market = ? "
                        + "ORDER BY report_date DESC, id DESC LIMIT 1",
                (rs, i) -> map(rs), market).stream().findFirst();
    }

    public List<DailyReport> findAll(String market, int limit) {
        if (market != null && !market.isBlank()) {
            return jdbc.query(
                    "SELECT id, report_date, market, content_md, data_snapshot, generated_by, created_at "
                            + "FROM daily_reports WHERE market = ? "
                            + "ORDER BY report_date DESC, id DESC LIMIT ?",
                    (rs, i) -> map(rs), market, limit);
        }
        return jdbc.query(
                "SELECT id, report_date, market, content_md, data_snapshot, generated_by, created_at "
                        + "FROM daily_reports "
                        + "ORDER BY report_date DESC, id DESC LIMIT ?",
                (rs, i) -> map(rs), limit);
    }

    private DailyReport map(ResultSet rs) throws SQLException {
        Date d = rs.getDate("report_date");
        Timestamp created = rs.getTimestamp("created_at");
        String snapshotRaw = rs.getString("data_snapshot");
        Object snapshotObj = parseSnapshot(snapshotRaw);
        return new DailyReport(
                rs.getLong("id"),
                d.toLocalDate().toString(),
                rs.getString("market"),
                rs.getString("content_md"),
                snapshotObj,
                rs.getString("generated_by"),
                created.toInstant()
        );
    }

    private Object parseSnapshot(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return mapper.readValue(raw, Object.class);
        } catch (JsonProcessingException e) {
            return raw;
        }
    }
}
