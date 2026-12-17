package com.pulsetrade.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.MarketNewsBriefingResponse;
import com.pulsetrade.model.Models.MarketNewsItem;
import com.pulsetrade.model.Models.ProductFlowTheme;
import com.pulsetrade.provider.GeminiClient;
import com.pulsetrade.provider.MarketNewsProvider;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * Aggregates international & Taiwan financial news and generates an AI-driven
 * daily focus & product/supply-chain capital flow briefing (with Redis cache
 * and deterministic keyword fallback).
 */
@Service
public class MarketNewsService {
    private static final Logger log = LoggerFactory.getLogger(MarketNewsService.class);
    static final String BRIEFING_CACHE_KEY = "market:news:briefing:v1";
    private static final Duration CACHE_TTL = Duration.ofMinutes(20);

    private final MarketNewsProvider newsProvider;
    private final GeminiClient geminiClient;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;

    public MarketNewsService(MarketNewsProvider newsProvider,
                             GeminiClient geminiClient,
                             StringRedisTemplate redis,
                             ObjectMapper mapper) {
        this.newsProvider = newsProvider;
        this.geminiClient = geminiClient;
        this.redis = redis;
        this.mapper = mapper;
    }

    public MarketNewsBriefingResponse getBriefing(String category, boolean forceRefresh) {
        MarketNewsBriefingResponse full = forceRefresh ? null : readCache();
        if (full == null) {
            full = buildFreshBriefing();
            writeCache(full);
        }
        String cat = category == null ? "ALL" : category.trim().toUpperCase(Locale.ROOT);
        if ("ALL".equals(cat) || cat.isBlank()) {
            return full;
        }
        List<MarketNewsItem> filtered = full.news().stream()
                .filter(n -> cat.equalsIgnoreCase(n.category()))
                .toList();
        return new MarketNewsBriefingResponse(
                full.asOf(),
                full.generatedBy(),
                full.headline(),
                full.keyTakeaways(),
                full.productFlows(),
                filtered,
                full.sourcesUsed()
        );
    }

    private MarketNewsBriefingResponse buildFreshBriefing() {
        Instant now = Instant.now();
        List<MarketNewsItem> news = newsProvider.fetchLatestNews();
        if (news == null || news.isEmpty()) {
            return new MarketNewsBriefingResponse(
                    now,
                    "TEMPLATE",
                    "目前暫無最新即時新聞，請稍後點擊重新整理。",
                    List.of("外部新聞來源暫時無回應，系統將於下次請求自動重試。"),
                    List.of(),
                    List.of(),
                    List.of()
            );
        }

        Set<String> sources = new LinkedHashSet<>();
        for (MarketNewsItem item : news) {
            if (item.source() != null && !item.source().isBlank()) {
                sources.add(item.source());
            }
        }

        Optional<AiBriefingPayload> aiResult = generateWithGemini(news);
        if (aiResult.isPresent()) {
            AiBriefingPayload p = aiResult.get();
            return new MarketNewsBriefingResponse(
                    now,
                    "GEMINI",
                    p.headline(),
                    p.keyTakeaways(),
                    p.productFlows(),
                    news,
                    List.copyOf(sources)
            );
        }

        AiBriefingPayload fallback = buildRuleBasedBriefing(news);
        return new MarketNewsBriefingResponse(
                now,
                "TEMPLATE",
                fallback.headline(),
                fallback.keyTakeaways(),
                fallback.productFlows(),
                news,
                List.copyOf(sources)
        );
    }

    private Optional<AiBriefingPayload> generateWithGemini(List<MarketNewsItem> news) {
        StringBuilder sb = new StringBuilder();
        sb.append("你是專業的全球宏觀與台美股供應鏈分析師。請根據以下最新國際財經、美股與台股新聞，");
        sb.append("整理今日焦點摘要，並分析目前資金與需求正流向哪些「產品與供應鏈主題」。\n");
        sb.append("請嚴格只回傳純 JSON（不要任何 Markdown 標記或多餘文字），格式如下：\n");
        sb.append("{\"headline\":\"一句話總結今日全球市場主軸（35字內）\",");
        sb.append("\"keyTakeaways\":[\"焦點1\",\"焦點2\",\"焦點3\",\"焦點4\"],");
        sb.append("\"productFlows\":[{\"theme\":\"產品或產業主題（如 AI 伺服器與先進封裝）\",");
        sb.append("\"direction\":\"BULLISH 或 BEARISH 或 NEUTRAL\",");
        sb.append("\"driver\":\"驅動此流向的核心時事（30字內）\",");
        sb.append("\"supplyChainImpact\":\"對台美股供應鏈與產品需求的影響說明（45字內）\",");
        sb.append("\"relatedSymbols\":[\"2330.TW\",\"NVDA\"]}]}\n");
        sb.append("規則：productFlows 產出 4 至 6 個最關鍵主題；台股代號請加上 .TW 或 .TWO；全程使用繁體中文。\n\n");
        sb.append("【最新新聞清單】\n");
        int limit = Math.min(28, news.size());
        for (int i = 0; i < limit; i++) {
            MarketNewsItem n = news.get(i);
            sb.append(i + 1).append(". [").append(n.category()).append("] ").append(n.title());
            if (n.summary() != null && !n.summary().isBlank()) {
                sb.append(" — ").append(n.summary());
            }
            sb.append("\n");
        }

        Optional<String> rawOpt = geminiClient.generateText(sb.toString());
        if (rawOpt.isEmpty()) {
            return Optional.empty();
        }
        return parseAiJson(rawOpt.get());
    }

    Optional<AiBriefingPayload> parseAiJson(String raw) {
        try {
            String cleaned = raw.trim();
            if (cleaned.startsWith("```")) {
                cleaned = cleaned.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "").trim();
            }
            int firstBrace = cleaned.indexOf('{');
            int lastBrace = cleaned.lastIndexOf('}');
            if (firstBrace >= 0 && lastBrace > firstBrace) {
                cleaned = cleaned.substring(firstBrace, lastBrace + 1);
            }
            JsonNode root = mapper.readTree(cleaned);
            String headline = root.path("headline").asText("").trim();
            if (headline.isBlank()) {
                return Optional.empty();
            }
            List<String> takeaways = new ArrayList<>();
            for (JsonNode t : root.path("keyTakeaways")) {
                String text = t.asText("").trim();
                if (!text.isBlank()) {
                    takeaways.add(text);
                }
            }
            List<ProductFlowTheme> flows = new ArrayList<>();
            for (JsonNode f : root.path("productFlows")) {
                String theme = f.path("theme").asText("").trim();
                if (theme.isBlank()) {
                    continue;
                }
                String dir = normalizeDirection(f.path("direction").asText("NEUTRAL"));
                String driver = f.path("driver").asText("").trim();
                String impact = f.path("supplyChainImpact").asText("").trim();
                List<String> syms = new ArrayList<>();
                for (JsonNode s : f.path("relatedSymbols")) {
                    String sym = s.asText("").trim().toUpperCase(Locale.ROOT);
                    if (!sym.isBlank()) {
                        syms.add(sym);
                    }
                }
                flows.add(new ProductFlowTheme(theme, dir, driver, impact, syms));
            }
            if (flows.isEmpty()) {
                return Optional.empty();
            }
            return Optional.of(new AiBriefingPayload(headline, takeaways, flows));
        } catch (Exception e) {
            log.warn("Failed to parse Gemini market news JSON: {}", e.toString());
            return Optional.empty();
        }
    }

    private AiBriefingPayload buildRuleBasedBriefing(List<MarketNewsItem> news) {
        String corpus = news.stream()
                .map(n -> (n.title() + " " + (n.summary() == null ? "" : n.summary())).toLowerCase(Locale.ROOT))
                .reduce("", (a, b) -> a + "\n" + b);

        List<ProductFlowTheme> themes = new ArrayList<>();
        addThemeIfMatched(themes, corpus,
                List.of("ai", "nvidia", "輝達", "台積電", "tsmc", "cowos", "hbm", "半導體", "晶片", "伺服器"),
                new ProductFlowTheme(
                        "AI 伺服器與先進製程／封裝",
                        "BULLISH",
                        "AI 算力與雲端資本支出新聞熱度居高不下",
                        "帶動先進製程代工、ABF 載板、高速 PCB 與散熱零組件需求續強。",
                        List.of("2330.TW", "2317.TW", "3037.TW", "2313.TW", "NVDA")));

        addThemeIfMatched(themes, corpus,
                List.of("低軌衛星", "太空", "spacex", "光通訊", "cpo", "矽光子", "網通", "6g", "5g"),
                new ProductFlowTheme(
                        "低軌衛星與高速光通訊（CPO）",
                        "BULLISH",
                        "資料中心高速傳輸與衛星寬頻布建加速",
                        "高頻微波元件、光收發模組與網通設備供應鏈訂單能見度提升。",
                        List.of("3491.TWO", "2454.TW", "2345.TW")));

        addThemeIfMatched(themes, corpus,
                List.of("fed", "聯準會", "利率", "降息", "通膨", "cpi", "美債", "殖利率", "央行", "金融"),
                new ProductFlowTheme(
                        "利率政策與高息防禦配置",
                        "NEUTRAL",
                        "市場聚焦央行利率路徑與通膨數據變化",
                        "利率預期波動牽動科技股估值，高股息 ETF 與金融族群具資金避風港效果。",
                        List.of("0056.TW", "0050.TW", "2881.TW")));

        addThemeIfMatched(themes, corpus,
                List.of("關稅", "tariff", "貿易", "制裁", "出口管制", "油價", "原油", "中東", "航運"),
                new ProductFlowTheme(
                        "關稅貿易變數與原物料／航運",
                        "BEARISH",
                        "國際地緣政治、關稅與運價消息引發成本疑慮",
                        "跨國製造與消費電子須留意毛利與拉貨節奏，留意供應鏈轉移受惠廠。",
                        List.of("2603.TW", "2327.TW", "2492.TW")));

        if (themes.isEmpty()) {
            themes.add(new ProductFlowTheme(
                    "權值科技與大盤核心配置",
                    "NEUTRAL",
                    "市場等待最新財報與總經指標指引",
                    "資金聚焦大型權值股與指數型 ETF，建議持續追蹤國際消息面變化。",
                    List.of("2330.TW", "0050.TW", "006208.TW")));
        }

        List<String> takeaways = news.stream()
                .limit(4)
                .map(n -> "[" + categoryLabel(n.category()) + "] " + n.title())
                .toList();

        String headline = "已彙整 " + news.size() + " 則國際與台美股即時新聞，聚焦 " + themes.get(0).theme() + " 等 "
                + themes.size() + " 大產品流向";
        return new AiBriefingPayload(headline, takeaways, themes);
    }

    private static void addThemeIfMatched(List<ProductFlowTheme> target,
                                          String corpus,
                                          List<String> keywords,
                                          ProductFlowTheme theme) {
        for (String kw : keywords) {
            if (corpus.contains(kw)) {
                target.add(theme);
                return;
            }
        }
    }

    private static String normalizeDirection(String raw) {
        String upper = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        if ("BULLISH".equals(upper) || "BEARISH".equals(upper) || "NEUTRAL".equals(upper)) {
            return upper;
        }
        return "NEUTRAL";
    }

    private static String categoryLabel(String cat) {
        return switch (cat == null ? "" : cat.toUpperCase(Locale.ROOT)) {
            case "INTL" -> "國際";
            case "US" -> "美股";
            case "TW" -> "台股";
            default -> "市場";
        };
    }

    private MarketNewsBriefingResponse readCache() {
        try {
            String json = redis.opsForValue().get(BRIEFING_CACHE_KEY);
            if (json == null || json.isBlank()) {
                return null;
            }
            return mapper.readValue(json, MarketNewsBriefingResponse.class);
        } catch (Exception e) {
            log.debug("Market news cache read skipped: {}", e.toString());
            return null;
        }
    }

    private void writeCache(MarketNewsBriefingResponse response) {
        try {
            if (response == null || response.news().isEmpty()) {
                return;
            }
            redis.opsForValue().set(BRIEFING_CACHE_KEY, mapper.writeValueAsString(response), CACHE_TTL);
        } catch (Exception e) {
            log.debug("Market news cache write skipped: {}", e.toString());
        }
    }

    record AiBriefingPayload(String headline, List<String> keyTakeaways, List<ProductFlowTheme> productFlows) {}
}
