package com.pulsetrade.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.MarketIndex;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Fetches Taiwan index futures (TXF day session and TXF-N after-hours electronic session)
 * from the official TAIFEX MIS quote endpoint without requiring an API key.
 */
@Component
public class TaifexProvider {
    private static final Logger log = LoggerFactory.getLogger(TaifexProvider.class);
    private static final String QUOTE_LIST_URL = "https://mis.taifex.com.tw/futures/api/getQuoteList";
    private static final String USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";
    private static final ZoneId TAIPEI_ZONE = ZoneId.of("Asia/Taipei");
    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("yyyyMMdd");
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("HHmmss");

    private final HttpClient http;
    private final ObjectMapper mapper;

    @Autowired
    public TaifexProvider(ObjectMapper mapper) {
        this(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build(), mapper);
    }

    TaifexProvider(HttpClient http, ObjectMapper mapper) {
        this.http = http;
        this.mapper = mapper;
    }

    /** Fetches near-month TXF regular day session (台指期貨). */
    public Optional<MarketIndex> fetchTxfDay() {
        return fetchTxfSession("0", "TXF", "台指期貨");
    }

    /** Fetches near-month TXF after-hours electronic session (台指電子盤). */
    public Optional<MarketIndex> fetchTxfAfterHours() {
        return fetchTxfSession("1", "TXF-N", "台指電子盤");
    }

    private Optional<MarketIndex> fetchTxfSession(String marketType, String symbol, String displayName) {
        try {
            String payload = "{\"MarketType\":\"" + marketType
                    + "\",\"SymbolType\":\"F\",\"KindID\":\"1\",\"CID\":\"TXF\","
                    + "\"ExpireMonth\":\"\",\"RowSize\":\"全部\",\"PageNo\":\"\","
                    + "\"SortColumn\":\"\",\"AscDesc\":\"A\"}";
            HttpRequest req = HttpRequest.newBuilder(URI.create(QUOTE_LIST_URL))
                    .timeout(Duration.ofSeconds(8))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload))
                    .build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.warn("TAIFEX getQuoteList (marketType={}) returned HTTP {}", marketType, res.statusCode());
                return Optional.empty();
            }
            return parseNearMonthQuote(res.body(), symbol, displayName);
        } catch (Exception e) {
            log.warn("Failed to fetch TAIFEX {} (marketType={}): {}", symbol, marketType, e.toString());
            return Optional.empty();
        }
    }

    public Optional<MarketIndex> parseNearMonthQuote(String json, String symbol, String displayName) {
        if (json == null || json.isBlank()) {
            return Optional.empty();
        }
        try {
            JsonNode root = mapper.readTree(json);
            if (!"0".equals(root.path("RtCode").asText(""))) {
                return Optional.empty();
            }
            JsonNode quoteList = root.path("RtData").path("QuoteList");
            if (!quoteList.isArray() || quoteList.isEmpty()) {
                return Optional.empty();
            }

            JsonNode fallbackContract = null;
            for (JsonNode item : quoteList) {
                String symId = item.path("SymbolID").asText("").trim();
                // Skip spot index row (TXF-S); only pick futures contracts (-F or -M)
                if (symId.isEmpty() || symId.endsWith("-S")) {
                    continue;
                }
                double last = parseNum(item.path("CLastPrice").asText(""));
                double ref = parseNum(item.path("CRefPrice").asText(""));
                if (last > 0.0) {
                    return Optional.of(buildIndex(item, symbol, displayName, last, ref, false));
                }
                if (fallbackContract == null && ref > 0.0) {
                    fallbackContract = item;
                }
            }

            if (fallbackContract != null) {
                double ref = parseNum(fallbackContract.path("CRefPrice").asText(""));
                return Optional.of(buildIndex(fallbackContract, symbol, displayName, ref, ref, true));
            }
            return Optional.empty();
        } catch (Exception e) {
            log.warn("Failed to parse TAIFEX response for {}: {}", symbol, e.toString());
            return Optional.empty();
        }
    }

    private static MarketIndex buildIndex(JsonNode item,
                                          String symbol,
                                          String displayName,
                                          double price,
                                          double refPrice,
                                          boolean isRefOnly) {
        double prevClose = refPrice > 0.0 ? refPrice : price;
        double diff = parseNum(item.path("CDiff").asText(""));
        double diffRate = parseNum(item.path("CDiffRate").asText(""));
        if (!isRefOnly && diff == 0.0 && prevClose > 0.0 && price != prevClose) {
            diff = round2(price - prevClose);
            diffRate = round2((diff / prevClose) * 100.0);
        }
        double open = positiveOr(parseNum(item.path("COpenPrice").asText("")), price);
        double high = positiveOr(parseNum(item.path("CHighPrice").asText("")), price);
        double low = positiveOr(parseNum(item.path("CLowPrice").asText("")), price);
        long volume = parseLong(item.path("CTotalVolume").asText(""));
        Instant ts = parseTimestamp(item.path("CDate").asText(""), item.path("CTime").asText(""));
        String status = item.path("Status").asText("").trim();
        String source = isRefOnly ? "REF" : ("TC".equalsIgnoreCase(status) ? "CLOSE" : "LIVE");

        return new MarketIndex(
                symbol,
                displayName,
                "tw",
                round2(price),
                round2(diff),
                round2(diffRate),
                round2(open),
                round2(high),
                round2(low),
                round2(prevClose),
                volume,
                ts,
                source,
                false
        );
    }

    private static Instant parseTimestamp(String cDate, String cTime) {
        try {
            String d = cDate == null ? "" : cDate.trim();
            String t = cTime == null ? "" : cTime.trim();
            if (d.length() == 8 && t.length() == 6) {
                LocalDate date = LocalDate.parse(d, DATE_FMT);
                LocalTime time = LocalTime.parse(t, TIME_FMT);
                return LocalDateTime.of(date, time).atZone(TAIPEI_ZONE).toInstant();
            }
        } catch (Exception ignored) {
        }
        return Instant.now();
    }

    private static double parseNum(String raw) {
        if (raw == null) return 0.0;
        String s = raw.trim().replace(",", "");
        if (s.isEmpty() || "-".equals(s) || "--".equals(s)) return 0.0;
        try {
            return Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return 0.0;
        }
    }

    private static long parseLong(String raw) {
        if (raw == null) return 0L;
        String s = raw.trim().replace(",", "");
        if (s.isEmpty() || "-".equals(s) || "--".equals(s)) return 0L;
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private static double positiveOr(double val, double fallback) {
        return val > 0.0 ? val : fallback;
    }

    private static double round2(double v) {
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }
}
