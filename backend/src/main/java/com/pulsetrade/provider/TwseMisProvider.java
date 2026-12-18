package com.pulsetrade.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Depth;
import com.pulsetrade.model.Models.DepthLevel;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Fetches real-time Taiwan quotes and 5-level order book depth from TWSE MIS
 * ({@code mis.twse.com.tw/stock/api/getStockInfo.jsp}).
 * Supports {@code tse_} (TWSE) and {@code otc_} (TPEx), max 50 symbols per request,
 * session cookie warm-up, empty {@code z} fallback to {@code pz}/{@code y} ({@code source=REF}),
 * and a circuit breaker (5 consecutive failures -> pause 60s with exponential backoff up to 5 min).
 */
@Component
public class TwseMisProvider {
    public record MisBatchResult(Map<String, Quote> quotes, Map<String, Depth> depths) {}

    private static final Logger log = LoggerFactory.getLogger(TwseMisProvider.class);
    private static final String INDEX_URL = "https://mis.twse.com.tw/stock/index.jsp";
    private static final String API_URL = "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=";
    private static final String USER_AGENT =
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    private static final int MAX_BATCH = 50;
    private static final int FAILURE_THRESHOLD = 5;
    private static final long BASE_BACKOFF_SECONDS = 60;
    private static final long MAX_BACKOFF_SECONDS = 300;

    private final HttpClient http;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final AtomicLong seqGen = new AtomicLong(1);
    private final Map<String, Depth> depthCache = new ConcurrentHashMap<>();

    private volatile boolean cookieWarmed = false;
    private final AtomicInteger consecutiveFailures = new AtomicInteger(0);
    private volatile Instant circuitOpenUntil = Instant.EPOCH;

    @Autowired
    public TwseMisProvider(ObjectMapper mapper) {
        this(HttpClient.newBuilder()
                        .connectTimeout(Duration.ofSeconds(5))
                        .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL))
                        .build(),
                mapper, Clock.systemUTC());
    }

    TwseMisProvider(HttpClient http, ObjectMapper mapper, Clock clock) {
        this.http = http;
        this.mapper = mapper;
        this.clock = clock;
    }

    public boolean isCircuitOpen() {
        return clock.instant().isBefore(circuitOpenUntil);
    }

    public Optional<Depth> getCachedDepth(String symbol) {
        return Optional.ofNullable(depthCache.get(symbol));
    }

    public MisBatchResult fetchBatch(List<Stock> stocks) {
        if (stocks == null || stocks.isEmpty() || isCircuitOpen()) {
            return new MisBatchResult(Map.of(), Map.of());
        }
        warmCookieIfNeeded();

        Map<String, Quote> allQuotes = new HashMap<>();
        Map<String, Depth> allDepths = new HashMap<>();

        for (int i = 0; i < stocks.size(); i += MAX_BATCH) {
            if (isCircuitOpen()) {
                break;
            }
            List<Stock> chunk = stocks.subList(i, Math.min(i + MAX_BATCH, stocks.size()));
            MisBatchResult part = fetchChunk(chunk);
            allQuotes.putAll(part.quotes());
            allDepths.putAll(part.depths());
        }
        return new MisBatchResult(allQuotes, allDepths);
    }

    private MisBatchResult fetchChunk(List<Stock> chunk) {
        Map<String, Stock> byCode = new HashMap<>();
        List<String> exChList = new ArrayList<>(chunk.size());
        for (Stock s : chunk) {
            String exCh = toExCh(s);
            if (exCh != null) {
                exChList.add(exCh);
                byCode.put(FinMindClient.stripTaiwanSuffix(s.symbol()), s);
            }
        }
        if (exChList.isEmpty()) {
            return new MisBatchResult(Map.of(), Map.of());
        }
        String joined = String.join("|", exChList);
        String url = API_URL + URLEncoder.encode(joined, StandardCharsets.UTF_8);
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", USER_AGENT)
                    .header("Referer", INDEX_URL)
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                recordFailure();
                log.warn("TWSE MIS returned HTTP {}", res.statusCode());
                return new MisBatchResult(Map.of(), Map.of());
            }
            recordSuccess();
            return parseResponse(res.body(), byCode);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            recordFailure();
            log.warn("TWSE MIS request interrupted: {}", e.toString());
            return new MisBatchResult(Map.of(), Map.of());
        } catch (Exception e) {
            recordFailure();
            log.warn("TWSE MIS request failed: {}", e.toString());
            return new MisBatchResult(Map.of(), Map.of());
        }
    }

    public MisBatchResult parseResponse(String json, Map<String, Stock> stocksByCode) {
        if (json == null || json.isBlank()) {
            return new MisBatchResult(Map.of(), Map.of());
        }
        Map<String, Quote> quotes = new HashMap<>();
        Map<String, Depth> depths = new HashMap<>();
        try {
            JsonNode root = mapper.readTree(json);
            JsonNode arr = root.path("msgArray");
            if (!arr.isArray()) {
                return new MisBatchResult(quotes, depths);
            }
            Instant now = clock.instant();
            for (JsonNode row : arr) {
                String code = row.path("c").asText("").trim().toUpperCase();
                if (code.isEmpty()) {
                    continue;
                }
                Stock stock = stocksByCode.get(code);
                String symbol;
                if (stock != null) {
                    symbol = stock.symbol();
                } else {
                    String ex = row.path("ex").asText("tse");
                    symbol = "otc".equalsIgnoreCase(ex) ? code + ".TWO" : code + ".TW";
                }

                double z = TwseOpenApiProvider.parseDouble(row.path("z").asText(""));
                double pz = TwseOpenApiProvider.parseDouble(row.path("pz").asText(""));
                double y = TwseOpenApiProvider.parseDouble(row.path("y").asText(""));

                double price;
                String source;
                if (z > 0) {
                    price = z;
                    source = "LIVE";
                } else if (pz > 0) {
                    price = pz;
                    source = "REF";
                } else if (y > 0) {
                    price = y;
                    source = "REF";
                } else {
                    continue;
                }

                double prevClose = y > 0 ? y : price;
                double open = TwseOpenApiProvider.parseDoubleOr(row.path("o").asText(""), price);
                double high = TwseOpenApiProvider.parseDoubleOr(row.path("h").asText(""), Math.max(open, price));
                double low = TwseOpenApiProvider.parseDoubleOr(row.path("l").asText(""), Math.min(open, price));
                long volumeLots = TwseOpenApiProvider.parseLong(row.path("v").asText(""));
                long volume = Math.max(0L, volumeLots * 1000L);

                List<DepthLevel> bids = parseDepthLevels(row.path("b").asText(""), row.path("g").asText(""));
                List<DepthLevel> asks = parseDepthLevels(row.path("a").asText(""), row.path("f").asText(""));
                if (!bids.isEmpty() || !asks.isEmpty()) {
                    Depth depth = new Depth(symbol, now, bids, asks);
                    depths.put(symbol, depth);
                    depthCache.put(symbol, depth);
                }

                double bid = !bids.isEmpty() ? bids.get(0).price() : price;
                int bidSize = !bids.isEmpty() ? bids.get(0).size() : 0;
                double ask = !asks.isEmpty() ? asks.get(0).price() : price;
                int askSize = !asks.isEmpty() ? asks.get(0).size() : 0;
                double spread = TwseOpenApiProvider.round2(Math.max(0.0, ask - bid));
                double change = TwseOpenApiProvider.round2(price - prevClose);
                double changePct = prevClose > 0 ? TwseOpenApiProvider.round2(change / prevClose * 100.0) : 0.0;

                Quote q = new Quote(symbol, seqGen.getAndIncrement(), now, price, bid, ask, spread,
                        bidSize, askSize, open, Math.max(high, Math.max(open, price)),
                        Math.min(low, Math.min(open, price)), prevClose, change, changePct,
                        volume, 0L, "TWD", source, false);
                quotes.put(symbol, q);
            }
        } catch (Exception e) {
            log.warn("Failed to parse TWSE MIS response: {}", e.toString());
        }
        return new MisBatchResult(quotes, depths);
    }

    static List<DepthLevel> parseDepthLevels(String pricesRaw, String sizesRaw) {
        if (pricesRaw == null || pricesRaw.isBlank()) {
            return List.of();
        }
        String[] prices = pricesRaw.split("_");
        String[] sizes = sizesRaw == null ? new String[0] : sizesRaw.split("_");
        List<DepthLevel> levels = new ArrayList<>(5);
        for (int i = 0; i < prices.length && levels.size() < 5; i++) {
            double p = TwseOpenApiProvider.parseDouble(prices[i]);
            if (p <= 0) {
                continue;
            }
            int sz = i < sizes.length ? (int) Math.max(0, TwseOpenApiProvider.parseLong(sizes[i])) : 0;
            levels.add(new DepthLevel(p, sz));
        }
        return levels;
    }

    static String toExCh(Stock stock) {
        if (stock == null || stock.symbol() == null || stock.symbol().isBlank()) {
            return null;
        }
        String sym = stock.symbol();
        if ("^TWII".equals(sym)) return "tse_t00.tw";
        if ("^TWOII".equals(sym)) return "otc_o00.tw";
        String market = stock.market();
        String code = FinMindClient.stripTaiwanSuffix(sym);
        if ("TWSE".equalsIgnoreCase(market)) {
            return "tse_" + code + ".tw";
        }
        if ("TPEX".equalsIgnoreCase(market)) {
            return "otc_" + code + ".tw";
        }
        if (market == null || market.isBlank()) {
            if (sym.endsWith(".TW")) return "tse_" + code + ".tw";
            if (sym.endsWith(".TWO")) return "otc_" + code + ".tw";
        }
        return null;
    }

    void recordFailure() {
        int count = consecutiveFailures.incrementAndGet();
        if (count >= FAILURE_THRESHOLD) {
            int exponent = Math.min(4, count - FAILURE_THRESHOLD);
            long backoff = Math.min(MAX_BACKOFF_SECONDS, BASE_BACKOFF_SECONDS * (1L << exponent));
            circuitOpenUntil = clock.instant().plusSeconds(backoff);
            log.warn("TWSE MIS circuit opened for {}s after {} consecutive failures", backoff, count);
        }
    }

    void recordSuccess() {
        consecutiveFailures.set(0);
        circuitOpenUntil = Instant.EPOCH;
    }

    int consecutiveFailures() {
        return consecutiveFailures.get();
    }

    private void warmCookieIfNeeded() {
        if (cookieWarmed) {
            return;
        }
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(INDEX_URL))
                    .timeout(Duration.ofSeconds(5))
                    .header("User-Agent", USER_AGENT)
                    .GET().build();
            http.send(req, HttpResponse.BodyHandlers.discarding());
            cookieWarmed = true;
        } catch (Exception e) {
            log.debug("TWSE MIS cookie warmup failed: {}", e.toString());
        }
    }
}
