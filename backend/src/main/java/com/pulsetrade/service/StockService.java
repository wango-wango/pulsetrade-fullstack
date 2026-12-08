package com.pulsetrade.service;

import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.repo.StockRepository;
import com.pulsetrade.web.ApiException;
import com.pulsetrade.web.Symbols;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

/** Reference-data access with in-memory cache refreshable after TWSE/TPEx sync. */
@Service
public class StockService {
    private final StockRepository repo;
    private volatile List<Stock> cache;
    private volatile Map<String, Stock> bySymbol;

    public StockService(StockRepository repo) {
        this.repo = repo;
    }

    public List<Stock> list() {
        List<Stock> c = cache;
        if (c == null) {
            c = refreshCache();
        }
        return c;
    }

    public List<Stock> refreshCache() {
        List<Stock> all = List.copyOf(repo.findAll());
        this.bySymbol = all.stream().collect(Collectors.toUnmodifiableMap(Stock::symbol, Function.identity(), (a, b) -> a));
        this.cache = all;
        return all;
    }

    public Optional<Stock> find(String normalizedSymbol) {
        if (bySymbol == null) {
            list();
        }
        return Optional.ofNullable(bySymbol.get(normalizedSymbol));
    }

    /** Validates the format, then resolves; 400 on bad format, 404 if unsupported. */
    public Stock get(String rawSymbol) {
        String symbol = Symbols.require(rawSymbol, "symbol");
        return find(symbol).orElseThrow(() -> ApiException.stockNotFound(symbol));
    }

    public List<Stock> search(String query, String market, int limit) {
        int clampedLimit = Math.max(1, Math.min(limit, 2000));
        String q = query == null ? "" : query.trim().toUpperCase(Locale.ROOT);
        String m = market == null ? "" : market.trim().toUpperCase(Locale.ROOT);

        List<Stock> all = list();
        if (q.isEmpty() && m.isEmpty() && all.size() <= 200) {
            return all.size() <= clampedLimit ? all : all.subList(0, clampedLimit);
        }

        return all.stream()
                .filter(s -> matchesMarket(s, m))
                .filter(s -> q.isEmpty()
                        || s.symbol().toUpperCase(Locale.ROOT).contains(q)
                        || s.name().toUpperCase(Locale.ROOT).contains(q))
                .sorted(Comparator
                        .comparingInt((Stock s) -> rankMatch(s, q))
                        .thenComparing(Stock::symbol))
                .limit(clampedLimit)
                .toList();
    }

    private static boolean matchesMarket(Stock s, String m) {
        if (m.isEmpty()) return true;
        if ("TW".equals(m)) {
            return "TWSE".equalsIgnoreCase(s.market()) || "TPEX".equalsIgnoreCase(s.market());
        }
        return m.equalsIgnoreCase(s.market());
    }

    private static int rankMatch(Stock s, String q) {
        if (q.isEmpty()) return 0;
        String sym = s.symbol().toUpperCase(Locale.ROOT);
        String bare = sym.replace(".TWO", "").replace(".TW", "");
        if (sym.equals(q) || bare.equals(q)) return 0;
        if (sym.startsWith(q) || bare.startsWith(q)) return 1;
        if (sym.contains(q)) return 2;
        return 3;
    }
}
