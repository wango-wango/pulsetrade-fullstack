package com.pulsetrade.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Fetches US/International quotes, daily candles, and market indices from Twelve Data
 * (when {@code TWELVE_DATA_API_KEY} is configured), with Yahoo Finance v8 chart fallback
 * for US & international indices so indices always have real data.
 */
@Component
public class TwelveDataProvider {
    private static final Logger log = LoggerFactory.getLogger(TwelveDataProvider.class);
    private static final String BASE_URL = "https://api.twelvedata.com";
    private static final String YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/";
    private static final String USER_AGENT =
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    private static final String PROVIDER_KEY = "twelvedata";
    private static final int MAX_PER_MINUTE = 6;
    private static final int MAX_PER_HOUR = 60;

    private static final Map<String, String> YAHOO_INDEX_MAP = Map.of(
            "SPX", "^GSPC",
            "IXIC", "^IXIC",
            "DJI", "^DJI",
            "SOX", "^SOX",
            "N225", "^N225",
            "HSI", "^HSI",
            "KS11", "^KS11",
            "GDAXI", "^GDAXI"
    );

    private final HttpClient http;
    private final ObjectMapper mapper;
    private final ProviderQuotaService quota;
    private final StringRedisTemplate redis;
    private final String apiKey;
    private final Deque<Instant> minuteWindow = new ArrayDeque<>();

    @Autowired
    public TwelveDataProvider(ObjectMapper mapper,
                              ProviderQuotaService quota,
                              StringRedisTemplate redis,
                              @Value("${pulsetrade.twelvedata.api-key:}") String apiKey) {
        this(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build(),
                mapper, quota, redis, apiKey);
    }

    TwelveDataProvider(HttpClient http, ObjectMapper mapper, ProviderQuotaService quota,
                       StringRedisTemplate redis, String apiKey) {
        this.http = http;
        this.mapper = mapper;
        this.quota = quota;
        this.redis = redis;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
    }

    public boolean isConfigured() {
        return !apiKey.isEmpty();
    }

    public Optional<Quote> fetchQuote(Stock stock) {
        if (stock == null) {
            return Optional.empty();
        }
        String cacheKey = "td:quote:" + stock.symbol();
        if (redis != null) {
            try {
                String cached = redis.opsForValue().get(cacheKey);
                if (cached != null) {
                    return Optional.of(mapper.readValue(cached, Quote.class));
                }
            } catch (Exception ignored) {
            }
        }

        Optional<Quote> result = Optional.empty();
        if (isConfigured() && tryAcquireRateLimit()) {
            result = fetchTwelveDataQuote(stock);
        }
        if (result.isEmpty()) {
            result = fetchYahooQuote(stock);
        }
        if (result.isPresent() && redis != null) {
            try {
                redis.opsForValue().set(cacheKey, mapper.writeValueAsString(result.get()), Duration.ofMinutes(5));
            } catch (Exception ignored) {
            }
        }
        return result;
    }

    public List<Candle> fetchDailyCandles(String symbol, int outputsize) {
        if (isConfigured() && tryAcquireRateLimit()) {
            List<Candle> candles = fetchTwelveDataCandles(symbol, outputsize);
            if (!candles.isEmpty()) {
                return candles;
            }
        }
        return fetchYahooCandles(symbol);
    }

    public Optional<MarketIndex> fetchIndex(String symbol, String name, String region) {
        if (isConfigured() && tryAcquireRateLimit()) {
            Optional<MarketIndex> td = fetchTwelveDataIndex(symbol, name, region);
            if (td.isPresent()) {
                return td;
            }
        }
        return fetchYahooIndex(symbol, name, region);
    }

    private Optional<Quote> fetchTwelveDataQuote(Stock stock) {
        try {
            String url = BASE_URL + "/quote?symbol=" + URLEncoder.encode(stock.symbol(), StandardCharsets.UTF_8)
                    + "&apikey=" + URLEncoder.encode(apiKey, StandardCharsets.UTF_8);
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 429) {
                quota.markExhausted(PROVIDER_KEY, Duration.ofMinutes(5));
                return Optional.empty();
            }
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                return Optional.empty();
            }
            JsonNode node = mapper.readTree(res.body());
            if ("error".equalsIgnoreCase(node.path("status").asText(""))) {
                return Optional.empty();
            }
            double close = TwseOpenApiProvider.parseDouble(node.path("close").asText(""));
            if (close <= 0) {
                return Optional.empty();
            }
            double open = TwseOpenApiProvider.parseDoubleOr(node.path("open").asText(""), close);
            double high = TwseOpenApiProvider.parseDoubleOr(node.path("high").asText(""), Math.max(open, close));
            double low = TwseOpenApiProvider.parseDoubleOr(node.path("low").asText(""), Math.min(open, close));
            double prevClose = TwseOpenApiProvider.parseDoubleOr(node.path("previous_close").asText(""), close);
            double change = TwseOpenApiProvider.parseDoubleOr(node.path("change").asText(""), close - prevClose);
            double changePct = TwseOpenApiProvider.parseDoubleOr(node.path("percent_change").asText(""),
                    prevClose > 0 ? (change / prevClose * 100.0) : 0.0);
            long volume = Math.max(0L, TwseOpenApiProvider.parseLong(node.path("volume").asText("")));
            return Optional.of(new Quote(stock.symbol(), 0L, Instant.now(), close, close, close, 0.0, 0, 0,
                    open, high, low, prevClose, TwseOpenApiProvider.round2(change),
                    TwseOpenApiProvider.round2(changePct), volume, 0L, stock.currency(), "CLOSE", false));
        } catch (Exception e) {
            log.debug("TwelveData quote failed for {}: {}", stock.symbol(), e.toString());
            return Optional.empty();
        }
    }

    private Optional<MarketIndex> fetchTwelveDataIndex(String symbol, String name, String region) {
        try {
            String url = BASE_URL + "/quote?symbol=" + URLEncoder.encode(symbol, StandardCharsets.UTF_8)
                    + "&apikey=" + URLEncoder.encode(apiKey, StandardCharsets.UTF_8);
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 429) {
                quota.markExhausted(PROVIDER_KEY, Duration.ofMinutes(5));
                return Optional.empty();
            }
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                return Optional.empty();
            }
            JsonNode node = mapper.readTree(res.body());
            if ("error".equalsIgnoreCase(node.path("status").asText(""))) {
                return Optional.empty();
            }
            double close = TwseOpenApiProvider.parseDouble(node.path("close").asText(""));
            if (close <= 0) {
                return Optional.empty();
            }
            double open = TwseOpenApiProvider.parseDoubleOr(node.path("open").asText(""), close);
            double high = TwseOpenApiProvider.parseDoubleOr(node.path("high").asText(""), close);
            double low = TwseOpenApiProvider.parseDoubleOr(node.path("low").asText(""), close);
            double prevClose = TwseOpenApiProvider.parseDoubleOr(node.path("previous_close").asText(""), close);
            double change = TwseOpenApiProvider.parseDoubleOr(node.path("change").asText(""), close - prevClose);
            double changePct = TwseOpenApiProvider.parseDoubleOr(node.path("percent_change").asText(""),
                    prevClose > 0 ? (change / prevClose * 100.0) : 0.0);
            long volume = Math.max(0L, TwseOpenApiProvider.parseLong(node.path("volume").asText("")));
            return Optional.of(new MarketIndex(symbol, name, region, close,
                    TwseOpenApiProvider.round2(change), TwseOpenApiProvider.round2(changePct),
                    open, high, low, prevClose, volume, Instant.now(), "CLOSE", false));
        } catch (Exception e) {
            log.debug("TwelveData index failed for {}: {}", symbol, e.toString());
            return Optional.empty();
        }
    }

    private List<Candle> fetchTwelveDataCandles(String symbol, int outputsize) {
        try {
            String url = BASE_URL + "/time_series?symbol=" + URLEncoder.encode(symbol, StandardCharsets.UTF_8)
                    + "&interval=1day&outputsize=" + Math.max(1, Math.min(outputsize, 500))
                    + "&apikey=" + URLEncoder.encode(apiKey, StandardCharsets.UTF_8);
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 429) {
                quota.markExhausted(PROVIDER_KEY, Duration.ofMinutes(5));
                return List.of();
            }
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                return List.of();
            }
            JsonNode root = mapper.readTree(res.body());
            if ("error".equalsIgnoreCase(root.path("status").asText(""))) {
                return List.of();
            }
            JsonNode values = root.path("values");
            if (!values.isArray()) {
                return List.of();
            }
            List<Candle> out = new ArrayList<>(values.size());
            for (JsonNode row : values) {
                String dt = row.path("datetime").asText("");
                if (dt.length() < 10) continue;
                double open = TwseOpenApiProvider.parseDouble(row.path("open").asText(""));
                double high = TwseOpenApiProvider.parseDouble(row.path("high").asText(""));
                double low = TwseOpenApiProvider.parseDouble(row.path("low").asText(""));
                double close = TwseOpenApiProvider.parseDouble(row.path("close").asText(""));
                long volume = Math.max(0L, TwseOpenApiProvider.parseLong(row.path("volume").asText("")));
                if (close <= 0) continue;
                if (open <= 0) open = close;
                high = Math.max(high > 0 ? high : close, Math.max(open, close));
                low = Math.min(low > 0 ? low : close, Math.min(open, close));
                Instant ts = LocalDate.parse(dt.substring(0, 10)).atStartOfDay(ZoneOffset.UTC).toInstant();
                out.add(new Candle(ts.getEpochSecond(), ts, open, high, low, close, volume));
            }
            out.sort(Comparator.comparingLong(Candle::time));
            return out;
        } catch (Exception e) {
            log.debug("TwelveData candles failed for {}: {}", symbol, e.toString());
            return List.of();
        }
    }

    private Optional<MarketIndex> fetchYahooIndex(String symbol, String name, String region) {
        String yahooSym = YAHOO_INDEX_MAP.getOrDefault(symbol, symbol);
        try {
            String url = YAHOO_CHART_URL + URLEncoder.encode(yahooSym, StandardCharsets.UTF_8)
                    + "?interval=1d&range=5d";
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                return Optional.empty();
            }
            JsonNode result = mapper.readTree(res.body()).path("chart").path("result");
            if (!result.isArray() || result.isEmpty()) {
                return Optional.empty();
            }
            JsonNode meta = result.get(0).path("meta");
            double price = meta.path("regularMarketPrice").asDouble(0);
            if (price <= 0) {
                return Optional.empty();
            }
            double prevClose = meta.path("chartPreviousClose").asDouble(
                    meta.path("previousClose").asDouble(price));
            if (prevClose <= 0) prevClose = price;
            double open = meta.path("regularMarketOpen").asDouble(price);
            double high = meta.path("regularMarketDayHigh").asDouble(price);
            double low = meta.path("regularMarketDayLow").asDouble(price);
            long volume = Math.max(0L, meta.path("regularMarketVolume").asLong(0));
            long marketTime = meta.path("regularMarketTime").asLong(0);
            Instant ts = marketTime > 0 ? Instant.ofEpochSecond(marketTime) : Instant.now();
            double change = TwseOpenApiProvider.round2(price - prevClose);
            double changePct = prevClose > 0 ? TwseOpenApiProvider.round2(change / prevClose * 100.0) : 0.0;
            return Optional.of(new MarketIndex(symbol, name, region,
                    TwseOpenApiProvider.round2(price), change, changePct,
                    TwseOpenApiProvider.round2(open), TwseOpenApiProvider.round2(high),
                    TwseOpenApiProvider.round2(low), TwseOpenApiProvider.round2(prevClose),
                    volume, ts, "CLOSE", false));
        } catch (Exception e) {
            log.debug("Yahoo index fallback failed for {}: {}", symbol, e.toString());
            return Optional.empty();
        }
    }

    private Optional<Quote> fetchYahooQuote(Stock stock) {
        String yahooSym = YAHOO_INDEX_MAP.getOrDefault(stock.symbol(), stock.symbol());
        try {
            String url = YAHOO_CHART_URL + URLEncoder.encode(yahooSym, StandardCharsets.UTF_8)
                    + "?interval=1d&range=5d";
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                return Optional.empty();
            }
            JsonNode result = mapper.readTree(res.body()).path("chart").path("result");
            if (!result.isArray() || result.isEmpty()) {
                return Optional.empty();
            }
            JsonNode meta = result.get(0).path("meta");
            double price = meta.path("regularMarketPrice").asDouble(0);
            if (price <= 0) {
                return Optional.empty();
            }
            double prevClose = meta.path("chartPreviousClose").asDouble(
                    meta.path("previousClose").asDouble(price));
            if (prevClose <= 0) prevClose = price;
            double open = meta.path("regularMarketOpen").asDouble(price);
            double high = meta.path("regularMarketDayHigh").asDouble(price);
            double low = meta.path("regularMarketDayLow").asDouble(price);
            long volume = Math.max(0L, meta.path("regularMarketVolume").asLong(0));
            long marketTime = meta.path("regularMarketTime").asLong(0);
            Instant ts = marketTime > 0 ? Instant.ofEpochSecond(marketTime) : Instant.now();
            double change = TwseOpenApiProvider.round2(price - prevClose);
            double changePct = prevClose > 0 ? TwseOpenApiProvider.round2(change / prevClose * 100.0) : 0.0;
            return Optional.of(new Quote(stock.symbol(), 0L, ts,
                    TwseOpenApiProvider.round2(price), TwseOpenApiProvider.round2(price),
                    TwseOpenApiProvider.round2(price), 0.0, 0, 0,
                    TwseOpenApiProvider.round2(open), TwseOpenApiProvider.round2(high),
                    TwseOpenApiProvider.round2(low), TwseOpenApiProvider.round2(prevClose),
                    change, changePct, volume, 0L, stock.currency(), "CLOSE", false));
        } catch (Exception e) {
            log.debug("Yahoo quote fallback failed for {}: {}", stock.symbol(), e.toString());
            return Optional.empty();
        }
    }

    private List<Candle> fetchYahooCandles(String symbol) {
        String yahooSym = YAHOO_INDEX_MAP.getOrDefault(symbol, symbol);
        try {
            String url = YAHOO_CHART_URL + URLEncoder.encode(yahooSym, StandardCharsets.UTF_8)
                    + "?interval=1d&range=1y";
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                return List.of();
            }
            JsonNode result = mapper.readTree(res.body()).path("chart").path("result");
            if (!result.isArray() || result.isEmpty()) {
                return List.of();
            }
            JsonNode r0 = result.get(0);
            JsonNode timestamps = r0.path("timestamp");
            JsonNode quoteNode = r0.path("indicators").path("quote");
            if (!timestamps.isArray() || !quoteNode.isArray() || quoteNode.isEmpty()) {
                return List.of();
            }
            JsonNode q = quoteNode.get(0);
            JsonNode opens = q.path("open");
            JsonNode highs = q.path("high");
            JsonNode lows = q.path("low");
            JsonNode closes = q.path("close");
            JsonNode volumes = q.path("volume");

            List<Candle> out = new ArrayList<>(timestamps.size());
            for (int i = 0; i < timestamps.size(); i++) {
                double close = closes.path(i).asDouble(0);
                if (close <= 0) continue;
                double open = opens.path(i).asDouble(close);
                if (open <= 0) open = close;
                double high = Math.max(highs.path(i).asDouble(close), Math.max(open, close));
                double low = Math.min(lows.path(i).asDouble(close) > 0 ? lows.path(i).asDouble(close) : close,
                        Math.min(open, close));
                long volume = Math.max(0L, volumes.path(i).asLong(0));
                long epochSec = timestamps.get(i).asLong();
                LocalDate d = Instant.ofEpochSecond(epochSec).atZone(ZoneOffset.UTC).toLocalDate();
                Instant ts = d.atStartOfDay(ZoneOffset.UTC).toInstant();
                out.add(new Candle(ts.getEpochSecond(), ts,
                        TwseOpenApiProvider.round2(open), TwseOpenApiProvider.round2(high),
                        TwseOpenApiProvider.round2(low), TwseOpenApiProvider.round2(close), volume));
            }
            out.sort(Comparator.comparingLong(Candle::time));
            return out;
        } catch (Exception e) {
            log.debug("Yahoo candles fallback failed for {}: {}", symbol, e.toString());
            return List.of();
        }
    }

    private synchronized boolean tryAcquireRateLimit() {
        Instant now = Instant.now();
        while (!minuteWindow.isEmpty() && minuteWindow.peekFirst().plusSeconds(60).isBefore(now)) {
            minuteWindow.pollFirst();
        }
        if (minuteWindow.size() >= MAX_PER_MINUTE) {
            return false;
        }
        if (!quota.tryConsume(PROVIDER_KEY, MAX_PER_HOUR)) {
            return false;
        }
        minuteWindow.addLast(now);
        return true;
    }
}
