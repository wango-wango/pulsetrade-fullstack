package com.pulsetrade.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TwseOpenApiProvider.StockAndQuote;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** Fetches TPEx (OTC mainboard) stock list/close snapshots and TPEx index (^TWOII). */
@Component
public class TpexOpenApiProvider {
    private static final Logger log = LoggerFactory.getLogger(TpexOpenApiProvider.class);
    private static final String MAINBOARD_URL = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes";
    private static final String INDEX_URL = "https://www.tpex.org.tw/openapi/v1/tpex_index";
    private static final String USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";
    private static final Pattern VALID_CODE = Pattern.compile("^[A-Z0-9]{2,8}$");
    private static final ZoneId TAIPEI = ZoneId.of("Asia/Taipei");
    private static final DateTimeFormatter YYYYMMDD = DateTimeFormatter.ofPattern("yyyyMMdd");

    private final HttpClient http;
    private final ObjectMapper mapper;

    @Autowired
    public TpexOpenApiProvider(ObjectMapper mapper) {
        this(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build(), mapper);
    }

    TpexOpenApiProvider(HttpClient http, ObjectMapper mapper) {
        this.http = http;
        this.mapper = mapper;
    }

    public List<StockAndQuote> fetchAllStocksAndClose() {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(MAINBOARD_URL))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.warn("TPEx mainboard quotes returned HTTP {}", res.statusCode());
                return List.of();
            }
            return parseMainboardQuotes(res.body());
        } catch (Exception e) {
            log.warn("Failed to fetch TPEx mainboard quotes: {}", e.toString());
            return List.of();
        }
    }

    public List<StockAndQuote> parseMainboardQuotes(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            JsonNode root = mapper.readTree(json);
            if (!root.isArray()) {
                return List.of();
            }
            List<StockAndQuote> out = new ArrayList<>(root.size());
            Instant fallbackNow = Instant.now();
            int skipped = 0;
            for (JsonNode row : root) {
                try {
                    Map<String, String> fields = normalizeRowKeys(row);
                    String code = fields.getOrDefault("SecuritiesCompanyCode", "").toUpperCase();
                    String name = fields.getOrDefault("CompanyName", "");
                    if (!VALID_CODE.matcher(code).matches() || name.isEmpty()) {
                        skipped++;
                        log.warn("Skipping TPEx row with missing/invalid code or name: code='{}', name='{}'", code, name);
                        continue;
                    }
                    String closeRaw = fields.getOrDefault("Close", "");
                    double close = TwseOpenApiProvider.parseDouble(closeRaw);
                    if (close <= 0) {
                        skipped++;
                        log.warn("Skipping TPEx row {} ({}) due to missing/invalid Close='{}'", code, name, closeRaw);
                        continue;
                    }
                    double open = TwseOpenApiProvider.parseDoubleOr(fields.getOrDefault("Open", ""), close);
                    double high = TwseOpenApiProvider.parseDoubleOr(fields.getOrDefault("High", ""), Math.max(open, close));
                    double low = TwseOpenApiProvider.parseDoubleOr(fields.getOrDefault("Low", ""), Math.min(open, close));
                    double change = TwseOpenApiProvider.parseDoubleOr(fields.getOrDefault("Change", ""), 0.0);
                    long volume = Math.max(0L, TwseOpenApiProvider.parseLong(fields.getOrDefault("TradingShares", "")));
                    double bid = TwseOpenApiProvider.parseDoubleOr(fields.getOrDefault("LatestBidPrice", ""), close);
                    // Handle official TPEx typo "LatesAskPrice" (with trimmed key) and fallback to "LatestAskPrice"
                    String askRaw = fields.containsKey("LatesAskPrice")
                            ? fields.get("LatesAskPrice")
                            : fields.getOrDefault("LatestAskPrice", "");
                    double ask = TwseOpenApiProvider.parseDoubleOr(askRaw, close);
                    if (bid <= 0) bid = close;
                    if (ask <= 0) ask = close;
                    double spread = TwseOpenApiProvider.round2(Math.max(0.0, ask - bid));

                    double prevClose = TwseOpenApiProvider.round2(close - change);
                    if (prevClose <= 0) prevClose = close;
                    double changePct = prevClose > 0 ? TwseOpenApiProvider.round2(change / prevClose * 100.0) : 0.0;
                    Instant ts = parseRocDate(fields.getOrDefault("Date", "")).orElse(fallbackNow);

                    String symbol = code + ".TWO";
                    String type = code.startsWith("00") ? "ETF" : "STOCK";
                    Stock stock = new Stock(symbol, name, type, "TPEX", "TWD", 0L, 2,
                            BigDecimal.valueOf(close), "TPEX");
                    Quote quote = new Quote(symbol, 0L, ts, close, bid, ask, spread, 0, 0,
                            open, Math.max(high, Math.max(open, close)), Math.min(low, Math.min(open, close)),
                            prevClose, TwseOpenApiProvider.round2(change), changePct, volume, 0L, "TWD", "CLOSE", false);
                    out.add(new StockAndQuote(stock, quote));
                } catch (RuntimeException e) {
                    skipped++;
                    log.warn("Skipping malformed TPEx row without aborting batch: {}", e.toString());
                }
            }
            if (skipped > 0) {
                log.warn("TPEx mainboard quotes parsed {} valid rows and skipped {} malformed/incomplete rows", out.size(), skipped);
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse TPEx mainboard quotes: {}", e.toString());
            return List.of();
        }
    }

    public Optional<MarketIndex> fetchIndex() {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(INDEX_URL))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.warn("TPEx index returned HTTP {}", res.statusCode());
                return Optional.empty();
            }
            return parseTpexIndex(res.body());
        } catch (Exception e) {
            log.warn("Failed to fetch TPEx index: {}", e.toString());
            return Optional.empty();
        }
    }

    public Optional<MarketIndex> parseTpexIndex(String json) {
        if (json == null || json.isBlank()) {
            return Optional.empty();
        }
        try {
            JsonNode root = mapper.readTree(json);
            if (!root.isArray() || root.isEmpty()) {
                return Optional.empty();
            }
            JsonNode latest = root.get(root.size() - 1);
            double close = TwseOpenApiProvider.parseDouble(latest.path("Close").asText(""));
            if (close <= 0) {
                return Optional.empty();
            }
            double open = TwseOpenApiProvider.parseDoubleOr(latest.path("Open").asText(""), close);
            double high = TwseOpenApiProvider.parseDoubleOr(latest.path("High").asText(""), close);
            double low = TwseOpenApiProvider.parseDoubleOr(latest.path("Low").asText(""), close);
            double change = TwseOpenApiProvider.parseDoubleOr(latest.path("Change").asText(""), 0.0);
            double prevClose = TwseOpenApiProvider.round2(close - change);
            if (prevClose <= 0) prevClose = close;
            double changePct = prevClose > 0 ? TwseOpenApiProvider.round2(change / prevClose * 100.0) : 0.0;
            Instant ts = parseGregorianDate(latest.path("Date").asText("")).orElseGet(Instant::now);
            return Optional.of(new MarketIndex("^TWOII", "櫃買指數", "tw", close,
                    TwseOpenApiProvider.round2(change), changePct, open, high, low, prevClose,
                    0L, ts, "CLOSE", false));
        } catch (Exception e) {
            log.warn("Failed to parse TPEx index: {}", e.toString());
            return Optional.empty();
        }
    }

    /** Trims leading/trailing whitespace on both JSON field names and string values. */
    static Map<String, String> normalizeRowKeys(JsonNode row) {
        Map<String, String> map = new LinkedHashMap<>();
        if (row == null || !row.isObject()) {
            return map;
        }
        Iterator<Map.Entry<String, JsonNode>> it = row.fields();
        while (it.hasNext()) {
            Map.Entry<String, JsonNode> entry = it.next();
            String key = entry.getKey() == null ? "" : entry.getKey().trim();
            if (!key.isEmpty()) {
                JsonNode val = entry.getValue();
                map.put(key, val == null || val.isNull() ? "" : val.asText("").trim());
            }
        }
        return map;
    }

    /** Parses ROC date string like {@code 1151130} (115+1911=2026, 11-30) into Taipei 13:30 close instant. */
    public static Optional<Instant> parseRocDate(String raw) {
        if (raw == null) return Optional.empty();
        String s = raw.replace("/", "").replace("-", "").trim();
        if (s.length() == 7 && s.chars().allMatch(Character::isDigit)) {
            try {
                int rocYear = Integer.parseInt(s.substring(0, 3));
                int month = Integer.parseInt(s.substring(3, 5));
                int day = Integer.parseInt(s.substring(5, 7));
                LocalDate date = LocalDate.of(rocYear + 1911, month, day);
                return Optional.of(date.atTime(13, 30).atZone(TAIPEI).toInstant());
            } catch (RuntimeException e) {
                return Optional.empty();
            }
        }
        return parseGregorianDate(s);
    }

    private static Optional<Instant> parseGregorianDate(String raw) {
        if (raw == null) return Optional.empty();
        String s = raw.replace("/", "").replace("-", "").trim();
        if (s.length() == 8 && s.chars().allMatch(Character::isDigit)) {
            try {
                LocalDate date = LocalDate.parse(s, YYYYMMDD);
                return Optional.of(date.atTime(13, 30).atZone(TAIPEI).toInstant());
            } catch (RuntimeException e) {
                return Optional.empty();
            }
        }
        return Optional.empty();
    }
}
