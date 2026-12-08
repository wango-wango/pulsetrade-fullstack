package com.pulsetrade.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.DividendYear;
import com.pulsetrade.model.Models.FinancialQuarter;
import com.pulsetrade.model.Models.ForeignHoldingPoint;
import com.pulsetrade.model.Models.FundamentalsResponse;
import com.pulsetrade.model.Models.InstitutionalFlow;
import com.pulsetrade.model.Models.InstitutionalResponse;
import com.pulsetrade.model.Models.MonthlyRevenue;
import com.pulsetrade.model.Models.PerPbrPoint;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.FinMindClient;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

/**
 * Institutional investor flows and fundamental analytics backed by FinMind v4 API
 * with 12-hour Redis caching and graceful fallback when Redis is unavailable.
 */
@Service
public class AnalyticsService {
    private static final Logger log = LoggerFactory.getLogger(AnalyticsService.class);
    private static final Duration CACHE_TTL = Duration.ofHours(12);
    static final String INST_KEY_PREFIX = "inst:";
    static final String FUND_KEY_PREFIX = "fund:";

    private final StockService stocks;
    private final FinMindClient finMind;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;

    public AnalyticsService(StockService stocks,
                            FinMindClient finMind,
                            StringRedisTemplate redis,
                            ObjectMapper mapper) {
        this.stocks = stocks;
        this.finMind = finMind;
        this.redis = redis;
        this.mapper = mapper;
    }

    public InstitutionalResponse institutional(String rawSymbol, int days) {
        Stock stock = stocks.get(rawSymbol);
        if (!isTaiwanStock(stock)) {
            return new InstitutionalResponse(stock.symbol(), "UNSUPPORTED", 0, List.of());
        }
        int clampedDays = Math.max(1, Math.min(days, 365));
        String key = INST_KEY_PREFIX + stock.symbol();

        InstitutionalResponse cached = readCache(key, InstitutionalResponse.class);
        if (cached != null && cached.flows() != null) {
            List<InstitutionalFlow> sliced = tail(cached.flows(), clampedDays);
            return new InstitutionalResponse(stock.symbol(), "CACHE", sliced.size(), sliced);
        }

        LocalDate startDate = LocalDate.now().minusDays(Math.max(400, clampedDays));
        List<InstitutionalFlow> flows = finMind.fetchInstitutional(stock.symbol(), startDate);
        if (!flows.isEmpty()) {
            writeCache(key, new InstitutionalResponse(stock.symbol(), "FINMIND", flows.size(), flows));
        }
        List<InstitutionalFlow> sliced = tail(flows, clampedDays);
        return new InstitutionalResponse(stock.symbol(), "FINMIND", sliced.size(), sliced);
    }

    public FundamentalsResponse fundamentals(String rawSymbol) {
        Stock stock = stocks.get(rawSymbol);
        if (!isTaiwanStock(stock)) {
            return new FundamentalsResponse(
                    stock.symbol(), "UNSUPPORTED",
                    List.of(), List.of(), List.of(), List.of(), List.of());
        }
        String key = FUND_KEY_PREFIX + stock.symbol();

        FundamentalsResponse cached = readCache(key, FundamentalsResponse.class);
        if (cached != null) {
            return new FundamentalsResponse(
                    stock.symbol(), "CACHE",
                    cached.revenues(), cached.valuations(), cached.dividends(),
                    cached.foreignHoldings(), cached.financials());
        }

        LocalDate today = LocalDate.now();
        String sym = stock.symbol();

        CompletableFuture<List<MonthlyRevenue>> revF =
                CompletableFuture.supplyAsync(() -> finMind.fetchMonthRevenue(sym, today.minusMonths(36)));
        CompletableFuture<List<PerPbrPoint>> perF =
                CompletableFuture.supplyAsync(() -> finMind.fetchPerPbr(sym, today.minusYears(2)));
        CompletableFuture<List<DividendYear>> divF =
                CompletableFuture.supplyAsync(() -> finMind.fetchDividends(sym, today.minusYears(10)));
        CompletableFuture<List<ForeignHoldingPoint>> holdF =
                CompletableFuture.supplyAsync(() -> finMind.fetchShareholding(sym, today.minusYears(1)));
        CompletableFuture<List<FinancialQuarter>> finF =
                CompletableFuture.supplyAsync(() -> finMind.fetchFinancials(sym, today.minusYears(3)));

        List<MonthlyRevenue> revenues = revF.join();
        List<PerPbrPoint> valuations = perF.join();
        List<DividendYear> dividends = divF.join();
        List<ForeignHoldingPoint> foreignHoldings = holdF.join();
        List<FinancialQuarter> financials = finF.join();

        FundamentalsResponse resp = new FundamentalsResponse(
                sym, "FINMIND", revenues, valuations, dividends, foreignHoldings, financials);

        if (!revenues.isEmpty() || !valuations.isEmpty() || !dividends.isEmpty()
                || !foreignHoldings.isEmpty() || !financials.isEmpty()) {
            writeCache(key, resp);
        }
        return resp;
    }

    private static boolean isTaiwanStock(Stock stock) {
        return "TWSE".equalsIgnoreCase(stock.market()) || "TPEX".equalsIgnoreCase(stock.market());
    }

    private static <T> List<T> tail(List<T> items, int max) {
        if (items == null || items.isEmpty()) {
            return List.of();
        }
        if (items.size() <= max) {
            return items;
        }
        return items.subList(items.size() - max, items.size());
    }

    private <T> T readCache(String key, Class<T> type) {
        if (redis == null) {
            return null;
        }
        try {
            String raw = redis.opsForValue().get(key);
            if (raw == null || raw.isBlank()) {
                return null;
            }
            return mapper.readValue(raw, type);
        } catch (RuntimeException | JsonProcessingException e) {
            log.warn("Analytics cache read failed for {}: {}", key, e.toString());
            return null;
        }
    }

    private void writeCache(String key, Object value) {
        if (redis == null) {
            return;
        }
        try {
            String json = mapper.writeValueAsString(value);
            redis.opsForValue().set(key, json, CACHE_TTL);
        } catch (RuntimeException | JsonProcessingException e) {
            log.warn("Analytics cache write failed for {}: {}", key, e.toString());
        }
    }
}
