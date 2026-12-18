package com.pulsetrade.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** Fetches TWSE (listed) full-market stock list/close snapshots and Taiwan indices. */
@Component
public class TwseOpenApiProvider {
    public record StockAndQuote(Stock stock, Quote quote) {}

    private static final Logger log = LoggerFactory.getLogger(TwseOpenApiProvider.class);
    private static final String STOCK_DAY_ALL_URL = "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL";
    private static final String MI_INDEX_URL = "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?type=IND&response=json";
    private static final String USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";
    private static final Pattern VALID_CODE = Pattern.compile("^[A-Z0-9]{2,8}$");

    private static final Map<String, String> INDEX_NAME_TO_SYMBOL = Map.of(
            "發行量加權股價指數", "^TWII",
            "電子類指數", "^TWELEC",
            "電子工業類指數", "^TWELEC",
            "金融保險類指數", "^TWFIN"
    );
    private static final Map<String, String> SYMBOL_TO_DISPLAY = Map.of(
            "^TWII", "加權指數",
            "^TWELEC", "電子指數",
            "^TWFIN", "金融保險"
    );

    private final HttpClient http;
    private final ObjectMapper mapper;

    @Autowired
    public TwseOpenApiProvider(ObjectMapper mapper) {
        this(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build(), mapper);
    }

    TwseOpenApiProvider(HttpClient http, ObjectMapper mapper) {
        this.http = http;
        this.mapper = mapper;
    }

    public List<StockAndQuote> fetchAllStocksAndClose() {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(STOCK_DAY_ALL_URL))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.warn("TWSE STOCK_DAY_ALL returned HTTP {}", res.statusCode());
                return List.of();
            }
            return parseStockDayAll(res.body());
        } catch (Exception e) {
            log.warn("Failed to fetch TWSE STOCK_DAY_ALL: {}", e.toString());
            return List.of();
        }
    }

    public List<StockAndQuote> parseStockDayAll(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            JsonNode root = mapper.readTree(json);
            if (!root.isArray()) {
                return List.of();
            }
            Instant now = Instant.now();
            List<StockAndQuote> out = new ArrayList<>(root.size());
            int skipped = 0;
            for (JsonNode row : root) {
                try {
                    String code = row.path("Code").asText("").trim().toUpperCase();
                    String name = row.path("Name").asText("").trim();
                    if (!VALID_CODE.matcher(code).matches() || name.isEmpty()) {
                        skipped++;
                        log.warn("Skipping TWSE row with missing/invalid Code or Name: code='{}', name='{}'", code, name);
                        continue;
                    }
                    String closeRaw = row.path("ClosingPrice").asText("");
                    double close = parseDouble(closeRaw);
                    if (close <= 0) {
                        skipped++;
                        log.warn("Skipping TWSE row {} ({}) due to missing/invalid ClosingPrice='{}'", code, name, closeRaw);
                        continue;
                    }
                    double open = parseDoubleOr(row.path("OpeningPrice").asText(""), close);
                    double high = parseDoubleOr(row.path("HighestPrice").asText(""), Math.max(open, close));
                    double low = parseDoubleOr(row.path("LowestPrice").asText(""), Math.min(open, close));
                    double change = parseDoubleOr(row.path("Change").asText(""), 0.0);
                    long volume = Math.max(0L, parseLong(row.path("TradeVolume").asText("")));
                    double prevClose = round2(close - change);
                    if (prevClose <= 0) {
                        prevClose = close;
                    }
                    double changePct = prevClose > 0 ? round2(change / prevClose * 100.0) : 0.0;

                    String symbol = code + ".TW";
                    String type = code.startsWith("00") ? "ETF" : "STOCK";
                    Stock stock = new Stock(symbol, name, type, "TWSE", "TWD", 0L, 2,
                            BigDecimal.valueOf(close), "TWSE");
                    Quote quote = new Quote(symbol, 0L, now, close, close, close, 0.0, 0, 0,
                            open, Math.max(high, Math.max(open, close)), Math.min(low, Math.min(open, close)),
                            prevClose, round2(change), changePct, volume, 0L, "TWD", "CLOSE", false);
                    out.add(new StockAndQuote(stock, quote));
                } catch (RuntimeException e) {
                    skipped++;
                    log.warn("Skipping malformed TWSE row without aborting batch: {}", e.toString());
                }
            }
            if (skipped > 0) {
                log.warn("TWSE STOCK_DAY_ALL parsed {} valid rows and skipped {} malformed/incomplete rows", out.size(), skipped);
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse TWSE STOCK_DAY_ALL: {}", e.toString());
            return List.of();
        }
    }

    public List<MarketIndex> fetchIndices() {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(MI_INDEX_URL))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.warn("TWSE MI_INDEX returned HTTP {}", res.statusCode());
                return List.of();
            }
            return parseMiIndex(res.body());
        } catch (Exception e) {
            log.warn("Failed to fetch TWSE MI_INDEX: {}", e.toString());
            return List.of();
        }
    }

    public List<MarketIndex> parseMiIndex(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            JsonNode root = mapper.readTree(json);
            List<MarketIndex> out = new ArrayList<>();
            Instant now = Instant.now();
            JsonNode tables = root.path("tables");
            if (tables.isArray()) {
                for (JsonNode table : tables) {
                    extractIndexRows(table.path("data"), now, out);
                }
            }
            if (out.isEmpty() && root.has("data1")) {
                extractIndexRows(root.path("data1"), now, out);
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse TWSE MI_INDEX: {}", e.toString());
            return List.of();
        }
    }

    private void extractIndexRows(JsonNode data, Instant now, List<MarketIndex> out) {
        if (!data.isArray()) {
            return;
        }
        for (JsonNode row : data) {
            if (!row.isArray() || row.size() < 5) {
                continue;
            }
            String name = row.get(0).asText("").trim();
            String sym = INDEX_NAME_TO_SYMBOL.get(name);
            if (sym == null) {
                continue;
            }
            if (out.stream().anyMatch(i -> i.symbol().equals(sym))) {
                continue;
            }
            double price = parseDouble(row.get(1).asText(""));
            if (price <= 0) {
                continue;
            }
            String signRaw = row.get(2).asText("");
            double sign = signRaw.contains("-") ? -1.0 : 1.0;
            double absChange = Math.abs(parseDoubleOr(row.get(3).asText(""), 0.0));
            double change = round2(sign * absChange);
            double changePct = parseDoubleOr(row.get(4).asText(""), 0.0);
            if (sign < 0 && changePct > 0) {
                changePct = -changePct;
            }
            double prevClose = round2(price - change);
            out.add(new MarketIndex(sym, SYMBOL_TO_DISPLAY.getOrDefault(sym, name), "tw",
                    price, change, round2(changePct), price, price, price, prevClose, 0L, now, "CLOSE", false));
        }
    }

    static double parseDouble(String raw) {
        if (raw == null) return 0.0;
        String s = raw.replace(",", "").replace("+", "").trim();
        if (s.isEmpty() || s.equals("-") || s.equals("--") || s.equals("---") || s.equals("X")) {
            return 0.0;
        }
        try {
            return Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return 0.0;
        }
    }

    static double parseDoubleOr(String raw, double fallback) {
        if (raw == null) return fallback;
        String s = raw.replace(",", "").replace("+", "").trim();
        if (s.isEmpty() || s.equals("-") || s.equals("--") || s.equals("---") || s.equals("X")) {
            return fallback;
        }
        try {
            return Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    static long parseLong(String raw) {
        if (raw == null) return 0L;
        String s = raw.replace(",", "").trim();
        if (s.isEmpty() || s.equals("-") || s.equals("--") || s.equals("---")) {
            return 0L;
        }
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    static double round2(double v) {
        if (Double.isNaN(v) || Double.isInfinite(v)) return 0.0;
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }
}
