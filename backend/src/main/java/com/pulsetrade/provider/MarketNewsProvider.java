package com.pulsetrade.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.MarketNewsItem;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import javax.xml.parsers.DocumentBuilderFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

/**
 * Multi-source international & Taiwan financial news aggregator:
 * 1) Anue / Cnyes public JSON newslist (wd_macro, us_stock, tw_stock)
 * 2) Google News Finance RSS (TW business + Global macro/tech)
 * 3) Optional Finnhub general market news when FINNHUB_API_KEY is configured.
 */
@Component
public class MarketNewsProvider {
    private static final Logger log = LoggerFactory.getLogger(MarketNewsProvider.class);
    private static final Duration TIMEOUT = Duration.ofSeconds(10);
    private static final String USER_AGENT = "PulseTrade/1.0 (+https://pulsetrade.local)";

    private static final Map<String, String> CNYES_CATEGORIES = Map.of(
            "wd_macro", "INTL",
            "us_stock", "US",
            "tw_stock", "TW"
    );

    private static final String GOOGLE_RSS_TW =
            "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=zh-TW&gl=TW&ceid=TW:zh-Hant";
    private static final String GOOGLE_RSS_INTL =
            "https://news.google.com/rss/search?q=semiconductor+OR+AI+OR+Fed+OR+tariff+when:2d&hl=en-US&gl=US&ceid=US:en";

    private final HttpClient http;
    private final ObjectMapper mapper;
    private final String finnhubApiKey;

    @Autowired
    public MarketNewsProvider(ObjectMapper mapper,
                              @Value("${pulsetrade.finnhub.api-key:}") String finnhubApiKey) {
        this(HttpClient.newBuilder()
                .connectTimeout(TIMEOUT)
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build(), mapper, finnhubApiKey);
    }

    MarketNewsProvider(HttpClient http, ObjectMapper mapper, String finnhubApiKey) {
        this.http = http;
        this.mapper = mapper;
        this.finnhubApiKey = finnhubApiKey == null ? "" : finnhubApiKey.trim();
    }

    public List<MarketNewsItem> fetchLatestNews() {
        Map<String, MarketNewsItem> deduped = new LinkedHashMap<>();

        // 1. Cnyes (Anue) categories
        for (Map.Entry<String, String> entry : CNYES_CATEGORIES.entrySet()) {
            for (MarketNewsItem item : fetchCnyesCategory(entry.getKey(), entry.getValue(), 10)) {
                addIfAbsent(deduped, item);
            }
        }

        // 2. Google News RSS (international macro/tech + Taiwan business backup)
        for (MarketNewsItem item : fetchGoogleRss(GOOGLE_RSS_INTL, "INTL", "Google News 國際", 8)) {
            addIfAbsent(deduped, item);
        }
        for (MarketNewsItem item : fetchGoogleRss(GOOGLE_RSS_TW, "TW", "Google News 財經", 8)) {
            addIfAbsent(deduped, item);
        }

        // 3. Optional Finnhub general market news
        if (!finnhubApiKey.isBlank()) {
            for (MarketNewsItem item : fetchFinnhubGeneral(8)) {
                addIfAbsent(deduped, item);
            }
        }

        return deduped.values().stream()
                .sorted(Comparator.comparing(MarketNewsItem::publishedAt).reversed())
                .limit(36)
                .toList();
    }

    private List<MarketNewsItem> fetchCnyesCategory(String cnyesCat, String category, int limit) {
        List<MarketNewsItem> out = new ArrayList<>();
        try {
            String url = "https://api.cnyes.com/media/api/v1/newslist/category/"
                    + URLEncoder.encode(cnyesCat, StandardCharsets.UTF_8)
                    + "?limit=" + limit;
            String body = get(url);
            if (body == null || body.isBlank()) {
                return out;
            }
            JsonNode data = mapper.readTree(body).path("items").path("data");
            if (!data.isArray()) {
                return out;
            }
            for (JsonNode n : data) {
                long newsId = n.path("newsId").asLong(0L);
                String title = cleanText(n.path("title").asText(""));
                if (title.isBlank()) {
                    continue;
                }
                String summary = cleanText(n.path("summary").asText(""));
                if (summary.length() > 180) {
                    summary = summary.substring(0, 177) + "...";
                }
                long publishAt = n.path("publishAt").asLong(0L);
                Instant ts = publishAt > 0 ? Instant.ofEpochSecond(publishAt) : Instant.now();
                String link = newsId > 0
                        ? "https://news.cnyes.com/news/id/" + newsId
                        : "https://news.cnyes.com/";
                out.add(new MarketNewsItem(
                        "cnyes-" + (newsId > 0 ? newsId : Math.abs(title.hashCode())),
                        title,
                        summary,
                        category,
                        "鉅亨網 Anue",
                        link,
                        ts
                ));
            }
        } catch (Exception e) {
            log.warn("Cnyes news fetch failed for {}: {}", cnyesCat, e.toString());
        }
        return out;
    }

    private List<MarketNewsItem> fetchGoogleRss(String url, String category, String fallbackSource, int limit) {
        List<MarketNewsItem> out = new ArrayList<>();
        try {
            String xml = get(url);
            if (xml == null || xml.isBlank()) {
                return out;
            }
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
            factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            factory.setXIncludeAware(false);
            factory.setExpandEntityReferences(false);

            Document doc = factory.newDocumentBuilder()
                    .parse(new ByteArrayInputStream(xml.getBytes(StandardCharsets.UTF_8)));
            NodeList items = doc.getElementsByTagName("item");
            int count = Math.min(limit, items.getLength());
            for (int i = 0; i < count; i++) {
                Element el = (Element) items.item(i);
                String rawTitle = cleanText(childText(el, "title"));
                String link = cleanText(childText(el, "link"));
                String pubDate = cleanText(childText(el, "pubDate"));
                String source = cleanText(childText(el, "source"));
                if (rawTitle.isBlank()) {
                    continue;
                }
                Instant ts = parseRfc1123(pubDate);
                out.add(new MarketNewsItem(
                        "rss-" + Math.abs((rawTitle + link).hashCode()),
                        rawTitle,
                        "",
                        category,
                        source.isBlank() ? fallbackSource : source,
                        link,
                        ts
                ));
            }
        } catch (Exception e) {
            log.warn("Google News RSS fetch failed for {}: {}", category, e.toString());
        }
        return out;
    }

    private List<MarketNewsItem> fetchFinnhubGeneral(int limit) {
        List<MarketNewsItem> out = new ArrayList<>();
        try {
            String url = "https://finnhub.io/api/v1/news?category=general&token="
                    + URLEncoder.encode(finnhubApiKey, StandardCharsets.UTF_8);
            String body = get(url);
            if (body == null || body.isBlank()) {
                return out;
            }
            JsonNode arr = mapper.readTree(body);
            if (!arr.isArray()) {
                return out;
            }
            int count = Math.min(limit, arr.size());
            for (int i = 0; i < count; i++) {
                JsonNode n = arr.get(i);
                String title = cleanText(n.path("headline").asText(""));
                if (title.isBlank()) {
                    continue;
                }
                String summary = cleanText(n.path("summary").asText(""));
                if (summary.length() > 180) {
                    summary = summary.substring(0, 177) + "...";
                }
                long dt = n.path("datetime").asLong(0L);
                Instant ts = dt > 0 ? Instant.ofEpochSecond(dt) : Instant.now();
                String source = cleanText(n.path("source").asText("Finnhub"));
                String link = cleanText(n.path("url").asText(""));
                long id = n.path("id").asLong(Math.abs(title.hashCode()));
                out.add(new MarketNewsItem(
                        "finnhub-" + id,
                        title,
                        summary,
                        "US",
                        source.isBlank() ? "Finnhub" : source,
                        link,
                        ts
                ));
            }
        } catch (Exception e) {
            log.warn("Finnhub news fetch failed: {}", e.toString());
        }
        return out;
    }

    private String get(String url) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(TIMEOUT)
                .header("User-Agent", USER_AGENT)
                .header("Accept", "application/json, application/rss+xml, application/xml, text/xml")
                .GET()
                .build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (res.statusCode() < 200 || res.statusCode() >= 300) {
            log.debug("News endpoint {} returned HTTP {}", url, res.statusCode());
            return null;
        }
        return res.body();
    }

    private static void addIfAbsent(Map<String, MarketNewsItem> map, MarketNewsItem item) {
        String key = item.title().toLowerCase(Locale.ROOT).replaceAll("[\\s\\p{Punct}]+", "");
        if (!key.isBlank() && !map.containsKey(key)) {
            map.put(key, item);
        }
    }

    private static String childText(Element parent, String tag) {
        NodeList nodes = parent.getElementsByTagName(tag);
        if (nodes.getLength() == 0 || nodes.item(0) == null) {
            return "";
        }
        return nodes.item(0).getTextContent();
    }

    private static Instant parseRfc1123(String raw) {
        if (raw == null || raw.isBlank()) {
            return Instant.now();
        }
        try {
            return ZonedDateTime.parse(raw, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
        } catch (Exception e) {
            return Instant.now();
        }
    }

    private static String cleanText(String raw) {
        if (raw == null) {
            return "";
        }
        return raw.replaceAll("<[^>]+>", " ")
                .replace("&amp;", "&")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replaceAll("\\s+", " ")
                .trim();
    }
}
