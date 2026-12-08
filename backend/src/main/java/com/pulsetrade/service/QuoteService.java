package com.pulsetrade.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.market.QuoteFallbackChain;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.QuoteList;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.repo.WatchlistRepository;
import com.pulsetrade.web.ApiException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/** Reads the latest quote snapshots (or resolves via {@link QuoteFallbackChain} in live mode). */
@Service
public class QuoteService {
    public static final String KEY_PREFIX = "quote:";
    public static final String INDEX_KEY = "quote:index";

    private static final List<String> PRIORITY_SYMBOLS = List.of(
            "2330.TW", "0050.TW", "2317.TW", "2454.TW", "2308.TW", "6488.TWO",
            "AAPL", "NVDA", "TSLA", "MSFT", "GOOGL"
    );
    private static final int MAX_LIVE_ALL = 100;

    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final StockService stocks;
    private final QuoteFallbackChain fallbackChain;
    private final WatchlistRepository watchlistRepo;
    private final boolean liveMode;

    public QuoteService(StringRedisTemplate redis,
                        ObjectMapper mapper,
                        StockService stocks,
                        QuoteFallbackChain fallbackChain,
                        WatchlistRepository watchlistRepo,
                        @Value("${pulsetrade.mode:live}") String mode) {
        this.redis = redis;
        this.mapper = mapper;
        this.stocks = stocks;
        this.fallbackChain = fallbackChain;
        this.watchlistRepo = watchlistRepo;
        this.liveMode = !"simulator".equalsIgnoreCase(mode);
    }

    public Quote get(String rawSymbol) {
        Stock stock = stocks.get(rawSymbol);
        if (liveMode) {
            return fallbackChain.resolve(stock)
                    .orElseThrow(() -> ApiException.quotesUnavailable("No quote available yet for '" + stock.symbol() + "'."));
        }
        try {
            String json = redis.opsForValue().get(KEY_PREFIX + stock.symbol());
            if (json == null) {
                throw ApiException.quotesUnavailable("No quote available yet for '" + stock.symbol() + "'.");
            }
            return mapper.readValue(json, Quote.class);
        } catch (DataAccessException | JsonProcessingException e) {
            throw ApiException.quotesUnavailable("Quote store is unavailable.");
        }
    }

    public QuoteList all() {
        if (liveMode) {
            return allLive();
        }
        List<Quote> out = new ArrayList<>();
        try {
            Set<String> active = redis.opsForSet().members(INDEX_KEY);
            if (active != null) {
                for (Stock s : stocks.list()) {
                    if (!active.contains(s.symbol())) {
                        continue;
                    }
                    String json = redis.opsForValue().get(KEY_PREFIX + s.symbol());
                    if (json != null) {
                        out.add(mapper.readValue(json, Quote.class));
                    }
                }
            }
        } catch (DataAccessException | JsonProcessingException e) {
            throw ApiException.quotesUnavailable("Quote store is unavailable.");
        }
        if (out.isEmpty()) {
            throw ApiException.quotesUnavailable("The simulator has not produced a first tick yet.");
        }
        return new QuoteList(out, Instant.now());
    }

    private QuoteList allLive() {
        Set<String> symbols = new LinkedHashSet<>();
        try {
            symbols.addAll(watchlistRepo.findAllWatchedSymbols());
        } catch (RuntimeException ignored) {
        }
        symbols.addAll(PRIORITY_SYMBOLS);

        List<Quote> out = new ArrayList<>();
        for (String sym : symbols) {
            if (out.size() >= MAX_LIVE_ALL) {
                break;
            }
            stocks.find(sym).flatMap(fallbackChain::resolve).ifPresent(out::add);
        }
        return new QuoteList(out, Instant.now());
    }
}
