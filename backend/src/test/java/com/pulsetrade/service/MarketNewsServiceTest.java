package com.pulsetrade.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.pulsetrade.model.Models.MarketNewsBriefingResponse;
import com.pulsetrade.model.Models.MarketNewsItem;
import com.pulsetrade.provider.GeminiClient;
import com.pulsetrade.provider.MarketNewsProvider;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

class MarketNewsServiceTest {
    private MarketNewsProvider newsProvider;
    private GeminiClient geminiClient;
    private StringRedisTemplate redis;
    private ValueOperations<String, String> valueOps;
    private ObjectMapper mapper;
    private MarketNewsService service;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        newsProvider = mock(MarketNewsProvider.class);
        geminiClient = mock(GeminiClient.class);
        redis = mock(StringRedisTemplate.class);
        valueOps = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(valueOps);
        when(valueOps.get(anyString())).thenReturn(null);
        mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        service = new MarketNewsService(newsProvider, geminiClient, redis, mapper);
    }

    @Test
    void usesGeminiJsonBriefingAndFiltersByCategory() {
        List<MarketNewsItem> sample = List.of(
                new MarketNewsItem("1", "NVIDIA 新一代 AI 伺服器出貨暴增", "帶動台積電 CoWoS 滿載", "US", "鉅亨網 Anue", "https://example.com/1", Instant.now()),
                new MarketNewsItem("2", "聯準會釋出鴿派訊號", "美債殖利率回落", "INTL", "Google News 國際", "https://example.com/2", Instant.now())
        );
        when(newsProvider.fetchLatestNews()).thenReturn(sample);
        when(geminiClient.generateText(anyString())).thenReturn(Optional.of("""
                ```json
                {
                  "headline": "AI 算力擴張與降息預期推升科技供應鏈",
                  "keyTakeaways": ["AI 伺服器需求強勁", "Fed 釋出降息訊號"],
                  "productFlows": [
                    {
                      "theme": "AI 伺服器與先進封裝",
                      "direction": "BULLISH",
                      "driver": "NVIDIA 新世代架構放量",
                      "supplyChainImpact": "台積電與載板廠受惠",
                      "relatedSymbols": ["2330.TW", "NVDA"]
                    }
                  ]
                }
                ```
                """));

        MarketNewsBriefingResponse all = service.getBriefing("ALL", true);
        assertEquals("GEMINI", all.generatedBy());
        assertEquals("AI 算力擴張與降息預期推升科技供應鏈", all.headline());
        assertEquals(1, all.productFlows().size());
        assertEquals(2, all.news().size());

        MarketNewsBriefingResponse intlOnly = service.getBriefing("INTL", true);
        assertEquals(1, intlOnly.news().size());
        assertEquals("INTL", intlOnly.news().get(0).category());
    }

    @Test
    void fallsBackToRuleBasedProductFlowsWhenGeminiUnavailable() {
        List<MarketNewsItem> sample = List.of(
                new MarketNewsItem("1", "台積電 CoWoS 產能吃緊 AI 晶片訂單滿手", "", "TW", "鉅亨網 Anue", "https://example.com/1", Instant.now()),
                new MarketNewsItem("2", "低軌衛星與 CPO 光通訊需求大爆發", "", "INTL", "鉅亨網 Anue", "https://example.com/2", Instant.now())
        );
        when(newsProvider.fetchLatestNews()).thenReturn(sample);
        when(geminiClient.generateText(anyString())).thenReturn(Optional.empty());

        MarketNewsBriefingResponse res = service.getBriefing("ALL", true);
        assertEquals("TEMPLATE", res.generatedBy());
        assertFalse(res.productFlows().isEmpty());
        assertTrue(res.productFlows().stream().anyMatch(f -> f.theme().contains("AI")));
        assertTrue(res.productFlows().stream().anyMatch(f -> f.theme().contains("低軌衛星")));
    }

    @Test
    void handlesEmptyNewsGracefully() {
        when(newsProvider.fetchLatestNews()).thenReturn(List.of());
        MarketNewsBriefingResponse res = service.getBriefing("ALL", true);
        assertEquals("TEMPLATE", res.generatedBy());
        assertTrue(res.news().isEmpty());
    }
}
