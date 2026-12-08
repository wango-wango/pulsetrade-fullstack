package com.pulsetrade.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Minimal REST client for Google Gemini generateContent API.
 * Never throws on missing API key, non-2xx responses, or network failures; returns {@link Optional#empty()}.
 */
@Component
public class GeminiClient {
    private static final Logger log = LoggerFactory.getLogger(GeminiClient.class);
    private static final String BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models/";
    private static final List<String> FALLBACK_MODELS = List.of(
            "gemini-3-flash-preview",
            "gemini-3.1-flash-lite-preview",
            "gemini-flash-latest");

    private static final Duration TIMEOUT = Duration.ofSeconds(30);
    private final HttpClient http;
    private final ObjectMapper mapper;
    private final String apiKey;
    private final String model;

    @Autowired
    public GeminiClient(ObjectMapper mapper,
                        @Value("${pulsetrade.gemini.api-key:}") String apiKey,
                        @Value("${pulsetrade.gemini.model:gemini-flash-latest}") String model) {
        this(HttpClient.newBuilder().connectTimeout(TIMEOUT).build(), mapper, apiKey, model);
    }

    GeminiClient(HttpClient http, ObjectMapper mapper, String apiKey, String model) {
        this.http = http;
        this.mapper = mapper;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = (model == null || model.isBlank()) ? "gemini-flash-latest" : model.trim();
    }

    public Optional<String> generateText(String prompt) {
        if (apiKey.isBlank() || prompt == null || prompt.isBlank()) {
            return Optional.empty();
        }
        java.util.LinkedHashSet<String> candidates = new java.util.LinkedHashSet<>();
        candidates.add(model);
        candidates.addAll(FALLBACK_MODELS);
        for (String targetModel : candidates) {
            Optional<String> result = callModel(targetModel, prompt);
            if (result.isPresent()) {
                return result;
            }
        }
        return Optional.empty();
    }

    private Optional<String> callModel(String targetModel, String prompt) {
        try {
            String encodedModel = URLEncoder.encode(targetModel, StandardCharsets.UTF_8);
            String encodedKey = URLEncoder.encode(apiKey, StandardCharsets.UTF_8);
            URI uri = URI.create(BASE_URL + encodedModel + ":generateContent?key=" + encodedKey);

            Map<String, Object> bodyMap = Map.of(
                    "contents", List.of(Map.of(
                            "parts", List.of(Map.of("text", prompt))
                    )),
                    "generationConfig", Map.of("temperature", 0.3)
            );
            String body = mapper.writeValueAsString(bodyMap);

            HttpRequest req = HttpRequest.newBuilder(uri)
                    .timeout(TIMEOUT)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                    .build();

            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.warn("Gemini API returned HTTP {} for model {}", res.statusCode(), targetModel);
                return Optional.empty();
            }

            JsonNode root = mapper.readTree(res.body());
            JsonNode textNode = root.path("candidates").path(0)
                    .path("content").path("parts").path(0).path("text");
            if (textNode.isTextual()) {
                String text = textNode.asText().trim();
                if (!text.isEmpty()) {
                    log.info("Generated report text via Gemini model {}", targetModel);
                    return Optional.of(text);
                }
            }
            log.warn("Gemini API response did not contain candidate text for model {}", targetModel);
            return Optional.empty();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("Gemini API call interrupted: {}", e.toString());
            return Optional.empty();
        } catch (Exception e) {
            log.warn("Gemini API call failed for model {}: {}", targetModel, e.toString());
            return Optional.empty();
        }
    }
}
