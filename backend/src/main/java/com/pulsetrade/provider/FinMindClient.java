package com.pulsetrade.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.DividendEvent;
import com.pulsetrade.model.Models.DividendYear;
import com.pulsetrade.model.Models.FinancialQuarter;
import com.pulsetrade.model.Models.ForeignHoldingPoint;
import com.pulsetrade.model.Models.InstitutionalFlow;
import com.pulsetrade.model.Models.MonthlyRevenue;
import com.pulsetrade.model.Models.PerPbrPoint;
import com.pulsetrade.model.Models.StockNewsItem;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Client for FinMind v4 API (daily prices, institutional flows, revenue, PER/PBR, dividends,
 * foreign shareholding, and quarterly financial statements).
 * Sends {@code Authorization: Bearer <token>} only when {@code FINMIND_API_TOKEN} is configured;
 * works anonymously otherwise using the lower anonymous hourly quota.
 */
@Component
public class FinMindClient {
    private static final Logger log = LoggerFactory.getLogger(FinMindClient.class);
    private static final String BASE_URL = "https://api.finmindtrade.com/api/v4/data";
    private static final String PROVIDER_KEY = "finmind";

    private final HttpClient http;
    private final ObjectMapper mapper;
    private final ProviderQuotaService quota;
    private final String token;
    private final int quotaWithToken;
    private final int quotaAnonymous;

    @Autowired
    public FinMindClient(ObjectMapper mapper,
                         ProviderQuotaService quota,
                         @Value("${pulsetrade.finmind.token:}") String token,
                         @Value("${pulsetrade.finmind.quota-with-token:550}") int quotaWithToken,
                         @Value("${pulsetrade.finmind.quota-anonymous:250}") int quotaAnonymous) {
        this(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build(),
                mapper, quota, token, quotaWithToken, quotaAnonymous);
    }

    FinMindClient(HttpClient http, ObjectMapper mapper, ProviderQuotaService quota,
                  String token, int quotaWithToken, int quotaAnonymous) {
        this.http = http;
        this.mapper = mapper;
        this.quota = quota;
        this.token = token == null ? "" : token.trim();
        this.quotaWithToken = quotaWithToken;
        this.quotaAnonymous = quotaAnonymous;
    }

    public List<Candle> fetchDailyCandles(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockPrice", symbol, startDate);
        return parseDailyCandles(body);
    }

    public List<InstitutionalFlow> fetchInstitutional(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockInstitutionalInvestorsBuySell", symbol, startDate);
        return parseInstitutional(body);
    }

    public List<MonthlyRevenue> fetchMonthRevenue(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockMonthRevenue", symbol, startDate);
        return parseMonthRevenue(body);
    }

    public List<PerPbrPoint> fetchPerPbr(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockPER", symbol, startDate);
        return parsePerPbr(body);
    }

    public List<DividendYear> fetchDividends(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockDividend", symbol, startDate);
        return parseDividends(body);
    }

    public List<ForeignHoldingPoint> fetchShareholding(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockShareholding", symbol, startDate);
        return parseShareholding(body);
    }

    public List<FinancialQuarter> fetchFinancials(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockFinancialStatements", symbol, startDate);
        return parseFinancials(body);
    }

    public List<StockNewsItem> fetchStockNews(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockNews", symbol, startDate);
        return parseStockNews(body);
    }

    public List<DividendEvent> fetchDividendEvents(String symbol, LocalDate startDate) {
        String body = fetchDatasetJson("TaiwanStockDividend", symbol, startDate);
        return parseDividendEvents(body);
    }

    private String fetchDatasetJson(String dataset, String symbol, LocalDate startDate) {
        String dataId = stripTaiwanSuffix(symbol);
        if (dataId.isEmpty() || !isTaiwanDataId(dataId) || http == null) {
            return null;
        }
        int limit = hasToken() ? quotaWithToken : quotaAnonymous;
        if (!quota.tryConsume(PROVIDER_KEY, limit)) {
            log.warn("FinMind quota exhausted for {} ({})", symbol, dataset);
            return null;
        }
        String url = BASE_URL + "?dataset=" + dataset + "&data_id=" + dataId + "&start_date=" + startDate;
        try {
            HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("Accept", "application/json")
                    .header("User-Agent", "PulseTrade/1.0")
                    .GET();
            if (hasToken()) {
                req.header("Authorization", "Bearer " + token);
            }
            HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 402 || res.statusCode() == 429) {
                quota.markExhausted(PROVIDER_KEY, Duration.ofMinutes(15));
                return null;
            }
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                log.warn("FinMind {} returned HTTP {} for {}", dataset, res.statusCode(), symbol);
                return null;
            }
            return res.body();
        } catch (Exception e) {
            log.warn("FinMind {} request failed for {}: {}", dataset, symbol, e.toString());
            return null;
        }
    }

    private JsonNode extractDataArray(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            JsonNode root = mapper.readTree(json);
            int status = root.path("status").asInt(200);
            if (status == 402 || status == 429) {
                quota.markExhausted(PROVIDER_KEY, Duration.ofMinutes(15));
                return null;
            }
            if (status < 200 || status >= 300) {
                return null;
            }
            JsonNode data = root.path("data");
            return data.isArray() ? data : null;
        } catch (Exception e) {
            log.warn("Failed to parse FinMind response: {}", e.toString());
            return null;
        }
    }

    public List<Candle> parseDailyCandles(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            List<Candle> out = new ArrayList<>(data.size());
            for (JsonNode row : data) {
                String dateStr = row.path("date").asText("");
                if (dateStr.isBlank()) {
                    continue;
                }
                double open = row.path("open").asDouble(0);
                double max = row.path("max").asDouble(0);
                double min = row.path("min").asDouble(0);
                double close = row.path("close").asDouble(0);
                long volume = Math.max(0L, row.path("Trading_Volume").asLong(0));
                if (close <= 0) {
                    continue;
                }
                if (open <= 0) open = close;
                double high = Math.max(max > 0 ? max : close, Math.max(open, close));
                double low = Math.min(min > 0 ? min : close, Math.min(open, close));
                LocalDate date = LocalDate.parse(dateStr);
                Instant ts = date.atStartOfDay(ZoneOffset.UTC).toInstant();
                out.add(new Candle(ts.getEpochSecond(), ts, open, high, low, close, volume));
            }
            out.sort(Comparator.comparingLong(Candle::time));
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse FinMind daily candles: {}", e.toString());
            return List.of();
        }
    }

    public List<InstitutionalFlow> parseInstitutional(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            Map<String, long[]> byDate = new TreeMap<>();
            // [0]=foreignNet, [1]=trustNet, [2]=dealerNet, [3]=totalBuy, [4]=totalSell
            for (JsonNode row : data) {
                String date = row.path("date").asText("");
                String name = row.path("name").asText("");
                if (date.isBlank() || name.isBlank()) {
                    continue;
                }
                long buy = row.path("buy").asLong(0L);
                long sell = row.path("sell").asLong(0L);
                long net = buy - sell;

                long[] acc = byDate.computeIfAbsent(date, d -> new long[5]);
                if ("Foreign_Investor".equalsIgnoreCase(name) || "Foreign_Dealer_Self".equalsIgnoreCase(name)) {
                    acc[0] += net;
                    acc[3] += buy;
                    acc[4] += sell;
                } else if ("Investment_Trust".equalsIgnoreCase(name)) {
                    acc[1] += net;
                    acc[3] += buy;
                    acc[4] += sell;
                } else if ("Dealer_self".equalsIgnoreCase(name) || "Dealer_Hedging".equalsIgnoreCase(name)) {
                    acc[2] += net;
                    acc[3] += buy;
                    acc[4] += sell;
                }
            }
            List<InstitutionalFlow> out = new ArrayList<>(byDate.size());
            for (var entry : byDate.entrySet()) {
                long[] acc = entry.getValue();
                long totalNet = acc[0] + acc[1] + acc[2];
                out.add(new InstitutionalFlow(entry.getKey(), acc[0], acc[1], acc[2], totalNet, acc[3], acc[4]));
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse FinMind institutional flows: {}", e.toString());
            return List.of();
        }
    }

    public List<MonthlyRevenue> parseMonthRevenue(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            Map<YearMonth, Long> byYm = new TreeMap<>();
            for (JsonNode row : data) {
                int year = row.path("revenue_year").asInt(0);
                int month = row.path("revenue_month").asInt(0);
                if (year <= 0 || month < 1 || month > 12) {
                    String dateStr = row.path("date").asText("");
                    if (dateStr.length() >= 7) {
                        LocalDate d = LocalDate.parse(dateStr);
                        year = d.getYear();
                        month = d.getMonthValue();
                    } else {
                        continue;
                    }
                }
                long revenue = row.path("revenue").asLong(0L);
                if (revenue <= 0) {
                    continue;
                }
                byYm.put(YearMonth.of(year, month), revenue);
            }
            List<MonthlyRevenue> out = new ArrayList<>(byYm.size());
            for (var entry : byYm.entrySet()) {
                YearMonth ym = entry.getKey();
                long rev = entry.getValue();
                Long prevYear = byYm.get(ym.minusYears(1));
                Long prevMonth = byYm.get(ym.minusMonths(1));
                Double yoy = (prevYear != null && prevYear > 0)
                        ? round2((rev - prevYear) * 100.0 / prevYear)
                        : null;
                Double mom = (prevMonth != null && prevMonth > 0)
                        ? round2((rev - prevMonth) * 100.0 / prevMonth)
                        : null;
                out.add(new MonthlyRevenue(ym.toString(), rev, yoy, mom));
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse FinMind month revenue: {}", e.toString());
            return List.of();
        }
    }

    public List<PerPbrPoint> parsePerPbr(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            Map<String, PerPbrPoint> byDate = new TreeMap<>();
            for (JsonNode row : data) {
                String date = row.path("date").asText("");
                if (date.isBlank()) {
                    continue;
                }
                double pe = row.path("PER").asDouble(0.0);
                double pb = row.path("PBR").asDouble(0.0);
                double yield = row.path("dividend_yield").asDouble(0.0);
                byDate.put(date, new PerPbrPoint(date, round2(pe), round2(pb), round2(yield)));
            }
            return new ArrayList<>(byDate.values());
        } catch (Exception e) {
            log.warn("Failed to parse FinMind PER/PBR: {}", e.toString());
            return List.of();
        }
    }

    public List<DividendYear> parseDividends(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            Map<Integer, double[]> byYear = new TreeMap<>();
            // [0]=cashDividend, [1]=stockDividend
            for (JsonNode row : data) {
                int year = extractDividendYear(row);
                if (year <= 0) {
                    continue;
                }
                double cash = row.path("CashEarningsDistribution").asDouble(0.0)
                        + row.path("CashStatutorySurplus").asDouble(0.0);
                double stock = row.path("StockEarningsDistribution").asDouble(0.0)
                        + row.path("StockStatutorySurplus").asDouble(0.0);
                double[] acc = byYear.computeIfAbsent(year, y -> new double[2]);
                acc[0] += cash;
                acc[1] += stock;
            }
            List<DividendYear> out = new ArrayList<>(byYear.size());
            for (var entry : byYear.entrySet()) {
                double[] acc = entry.getValue();
                out.add(new DividendYear(entry.getKey(), round4(acc[0]), round4(acc[1])));
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse FinMind dividends: {}", e.toString());
            return List.of();
        }
    }

    public List<ForeignHoldingPoint> parseShareholding(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            Map<String, ForeignHoldingPoint> byDate = new TreeMap<>();
            for (JsonNode row : data) {
                String date = row.path("date").asText("");
                if (date.isBlank()) {
                    continue;
                }
                double foreignRatio = row.path("ForeignInvestmentSharesRatio").asDouble(0.0);
                double remainingRatio = row.path("ForeignInvestmentRemainRatio").asDouble(0.0);
                byDate.put(date, new ForeignHoldingPoint(date, round2(foreignRatio), round2(remainingRatio)));
            }
            return new ArrayList<>(byDate.values());
        } catch (Exception e) {
            log.warn("Failed to parse FinMind shareholding: {}", e.toString());
            return List.of();
        }
    }

    public List<FinancialQuarter> parseFinancials(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            Map<String, Map<String, Double>> byDate = new TreeMap<>();
            for (JsonNode row : data) {
                String date = row.path("date").asText("");
                String type = row.path("type").asText("");
                if (date.isBlank() || type.isBlank()) {
                    continue;
                }
                if (!row.has("value") || row.path("value").isNull()) {
                    continue;
                }
                if ("Revenue".equals(type) || "GrossProfit".equals(type)
                        || "OperatingIncome".equals(type) || "IncomeAfterTaxes".equals(type)
                        || "EPS".equals(type)) {
                    double val = row.path("value").asDouble(Double.NaN);
                    if (!Double.isNaN(val)) {
                        byDate.computeIfAbsent(date, d -> new HashMap<>()).put(type, val);
                    }
                }
            }
            List<FinancialQuarter> out = new ArrayList<>(byDate.size());
            for (var entry : byDate.entrySet()) {
                LocalDate d = LocalDate.parse(entry.getKey());
                int q = (d.getMonthValue() - 1) / 3 + 1;
                String quarter = d.getYear() + "Q" + q;
                Map<String, Double> vals = entry.getValue();
                double revenue = vals.getOrDefault("Revenue", 0.0);
                Double eps = vals.containsKey("EPS") ? round2(vals.get("EPS")) : null;
                if (revenue <= 0 && eps == null) {
                    continue;
                }
                Double grossMargin = (revenue > 0 && vals.containsKey("GrossProfit"))
                        ? round2(vals.get("GrossProfit") * 100.0 / revenue)
                        : null;
                Double operatingMargin = (revenue > 0 && vals.containsKey("OperatingIncome"))
                        ? round2(vals.get("OperatingIncome") * 100.0 / revenue)
                        : null;
                Double netMargin = (revenue > 0 && vals.containsKey("IncomeAfterTaxes"))
                        ? round2(vals.get("IncomeAfterTaxes") * 100.0 / revenue)
                        : null;
                out.add(new FinancialQuarter(quarter, revenue, grossMargin, operatingMargin, netMargin, eps));
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse FinMind financials: {}", e.toString());
            return List.of();
        }
    }

    public List<StockNewsItem> parseStockNews(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            List<StockNewsItem> out = new ArrayList<>(data.size());
            for (JsonNode row : data) {
                String date = row.path("date").asText("").trim();
                String title = row.path("title").asText("").trim();
                String source = row.path("source").asText("").trim();
                String link = row.path("link").asText("").trim();
                if (title.isEmpty() || date.isEmpty()) {
                    continue;
                }
                out.add(new StockNewsItem(date, title, source, link));
            }
            out.sort(Comparator.comparing(StockNewsItem::date).reversed());
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse FinMind stock news: {}", e.toString());
            return List.of();
        }
    }

    public List<DividendEvent> parseDividendEvents(String json) {
        JsonNode data = extractDataArray(json);
        if (data == null) {
            return List.of();
        }
        try {
            List<DividendEvent> out = new ArrayList<>(data.size());
            for (JsonNode row : data) {
                double cash = row.path("CashEarningsDistribution").asDouble(0.0)
                        + row.path("CashStatutorySurplus").asDouble(0.0);
                if (cash <= 0.0) {
                    continue;
                }
                LocalDate parsedDate = parseDividendExDate(row);
                if (parsedDate == null) {
                    continue;
                }
                out.add(new DividendEvent(
                        parsedDate.toString(),
                        parsedDate.getYear(),
                        parsedDate.getMonthValue(),
                        round4(cash)
                ));
            }
            out.sort(Comparator.comparing(DividendEvent::exDate).reversed());
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse FinMind dividend events: {}", e.toString());
            return List.of();
        }
    }

    private static LocalDate parseDividendExDate(JsonNode row) {
        String exDate = row.path("CashExDividendTradingDate").asText("").trim();
        LocalDate parsed = tryParseIsoDate(exDate);
        if (parsed != null) {
            return parsed;
        }
        String fallback = row.path("date").asText("").trim();
        return tryParseIsoDate(fallback);
    }

    private static LocalDate tryParseIsoDate(String raw) {
        if (raw == null || raw.length() < 10) {
            return null;
        }
        try {
            return LocalDate.parse(raw.substring(0, 10));
        } catch (Exception e) {
            return null;
        }
    }

    private static int extractDividendYear(JsonNode row) {
        String dateStr = row.path("date").asText("");
        if (dateStr.length() >= 4) {
            try {
                int y = Integer.parseInt(dateStr.substring(0, 4));
                if (y >= 1900) return y;
            } catch (NumberFormatException ignored) {
                // fall through
            }
        }
        String yearStr = row.path("year").asText("").trim();
        if (!yearStr.isEmpty()) {
            String digits = yearStr.replaceAll("[^0-9]", "");
            if (!digits.isEmpty()) {
                try {
                    int y = Integer.parseInt(digits.length() > 4 ? digits.substring(0, 4) : digits);
                    if (y >= 1900) return y;
                    if (y > 0 && y < 300) return y + 1911;
                } catch (NumberFormatException ignored) {
                    // ignore
                }
            }
        }
        return 0;
    }

    private static double round2(double v) {
        if (Double.isNaN(v) || Double.isInfinite(v)) return 0.0;
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    private static double round4(double v) {
        if (Double.isNaN(v) || Double.isInfinite(v)) return 0.0;
        return BigDecimal.valueOf(v).setScale(4, RoundingMode.HALF_UP).doubleValue();
    }

    private static boolean isTaiwanDataId(String dataId) {
        return !dataId.isEmpty() && Character.isDigit(dataId.charAt(0));
    }

    public boolean hasToken() {
        return !token.isEmpty();
    }

    public static String stripTaiwanSuffix(String symbol) {
        if (symbol == null) return "";
        String s = symbol.trim().toUpperCase();
        if (s.endsWith(".TWO")) return s.substring(0, s.length() - 4);
        if (s.endsWith(".TW")) return s.substring(0, s.length() - 3);
        return s;
    }
}
