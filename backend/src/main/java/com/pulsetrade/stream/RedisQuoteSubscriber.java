package com.pulsetrade.stream;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.DepthLevel;
import com.pulsetrade.model.Models.MarketOverview;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.QuoteSummary;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.connection.Message;
import org.springframework.data.redis.connection.MessageListener;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Receives every tick from Redis Pub/Sub ({@code channel:quotes:public}, legacy {@code pulsetrade:quotes},
 * and {@code channel:quotes:vip}) on every instance and delegates STOMP routing to {@link MarketDataRouter}.
 */
@Component
public class RedisQuoteSubscriber implements MessageListener {
    private static final Logger log = LoggerFactory.getLogger(RedisQuoteSubscriber.class);

    private final ObjectMapper mapper;
    private final SimpMessagingTemplate template;
    private final MarketDataRouter router;
    private final Map<String, Quote> latest = new ConcurrentHashMap<>();

    public RedisQuoteSubscriber(ObjectMapper mapper, SimpMessagingTemplate template, MarketDataRouter router) {
        this.mapper = mapper;
        this.template = template;
        this.router = router;
    }

    @Override
    public void onMessage(Message message, byte[] pattern) {
        try {
            String channel = new String(message.getChannel(), StandardCharsets.UTF_8);
            if (MarketDataRouter.VIP_CHANNEL.equals(channel)) {
                JsonNode root = mapper.readTree(message.getBody());
                Quote q = mapper.treeToValue(root, Quote.class);
                List<DepthLevel> bids = parseDepthLevels(root.get("bids"));
                List<DepthLevel> asks = parseDepthLevels(root.get("asks"));
                router.onVipQuote(q, bids, asks);
            } else {
                Quote q = mapper.readValue(message.getBody(), Quote.class);
                latest.put(q.symbol(), q);
                router.onPublicQuote(q);
            }
        } catch (Exception e) {
            log.warn("Dropping malformed quote message: {}", e.toString());
        }
    }

    private static List<DepthLevel> parseDepthLevels(JsonNode arrayNode) {
        if (arrayNode == null || !arrayNode.isArray() || arrayNode.isEmpty()) {
            return List.of();
        }
        List<DepthLevel> levels = new ArrayList<>(arrayNode.size());
        for (JsonNode item : arrayNode) {
            if (item != null && item.isObject() && item.has("price") && item.has("size")) {
                levels.add(new DepthLevel(item.get("price").asDouble(), item.get("size").asInt()));
            }
        }
        return levels;
    }

    @Scheduled(fixedRate = 1000)
    public void broadcastOverview() {
        if (latest.isEmpty()) {
            return;
        }
        List<Quote> quotes = latest.values().stream().sorted(Comparator.comparing(Quote::symbol)).toList();
        int adv = 0;
        int dec = 0;
        int unch = 0;
        for (Quote q : quotes) {
            if (q.change() > 0) adv++;
            else if (q.change() < 0) dec++;
            else unch++;
        }
        List<QuoteSummary> summaries = quotes.stream()
                .map(q -> new QuoteSummary(q.symbol(), q.price(), q.change(), q.changePercent(), q.volume()))
                .toList();
        template.convertAndSend("/topic/market-overview",
                new MarketOverview(Instant.now().truncatedTo(ChronoUnit.MILLIS), adv, dec, unch, summaries));
    }
}
