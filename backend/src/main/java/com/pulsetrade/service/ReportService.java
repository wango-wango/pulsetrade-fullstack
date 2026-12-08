package com.pulsetrade.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.market.MarketSyncService;
import com.pulsetrade.model.Models.DailyReport;
import com.pulsetrade.model.Models.FieldIssue;
import com.pulsetrade.model.Models.InstitutionalFlow;
import com.pulsetrade.model.Models.InstitutionalResponse;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.MarketsOverview;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.model.Models.PositionItem;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.provider.GeminiClient;
import com.pulsetrade.repo.DailyReportRepository;
import com.pulsetrade.stream.MarketDataRouter;
import com.pulsetrade.web.ApiException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Generates, schedules, and stores daily TW and US market summary reports powered by Gemini
 * with a deterministic Traditional Chinese Markdown template fallback.
 */
@Service
public class ReportService {
    private static final Logger log = LoggerFactory.getLogger(ReportService.class);
    private static final ZoneId TAIPEI_ZONE = ZoneId.of("Asia/Taipei");
    private static final List<String> TW_KEY_SYMBOLS = List.of("2330.TW", "0050.TW", "2317.TW", "2454.TW");
    private static final List<String> US_KEY_SYMBOLS = List.of("AAPL", "NVDA", "TSLA", "MSFT", "GOOGL");

    private final DailyReportRepository reportRepo;
    private final GeminiClient geminiClient;
    private final Optional<MarketSyncService> marketSync;
    private final MarketDataRouter router;
    private final AnalyticsService analyticsService;
    private final PositionService positionService;
    private final ObjectMapper mapper;
    private final String mode;

    @Autowired
    public ReportService(DailyReportRepository reportRepo,
                         GeminiClient geminiClient,
                         Optional<MarketSyncService> marketSync,
                         MarketDataRouter router,
                         AnalyticsService analyticsService,
                         PositionService positionService,
                         ObjectMapper mapper,
                         @Value("${pulsetrade.mode:live}") String mode) {
        this.reportRepo = reportRepo;
        this.geminiClient = geminiClient;
        this.marketSync = marketSync;
        this.router = router;
        this.analyticsService = analyticsService;
        this.positionService = positionService;
        this.mapper = mapper;
        this.mode = mode == null ? "live" : mode.trim();
    }

    public List<DailyReport> list(String rawMarket, int limit) {
        int clampedLimit = Math.max(1, Math.min(limit, 100));
        String market = null;
        if (rawMarket != null && !rawMarket.isBlank()) {
            market = requireMarket(rawMarket);
        }
        return reportRepo.findAll(market, clampedLimit);
    }

    public DailyReport latest(String rawMarket) {
        String market = requireMarket(rawMarket);
        return reportRepo.findLatest(market)
                .orElseThrow(() -> ApiException.reportNotFound(market));
    }

    public DailyReport generate(String rawMarket) {
        String market = requireMarket(rawMarket);
        LocalDate reportDate = LocalDate.now(TAIPEI_ZONE);

        Map<String, Object> dataSnapshot = new LinkedHashMap<>();
        dataSnapshot.put("reportDate", reportDate.toString());
        dataSnapshot.put("market", market);

        MarketsOverview indices = fetchIndices();
        if (indices != null) {
            dataSnapshot.put("indices", indices);
        }

        List<String> keySymbols = "TW".equals(market) ? TW_KEY_SYMBOLS : US_KEY_SYMBOLS;
        List<Quote> keyQuotes = fetchKeyQuotes(keySymbols);
        dataSnapshot.put("keyQuotes", keyQuotes);

        InstitutionalResponse institutional = null;
        if ("TW".equals(market)) {
            institutional = fetchTwInstitutional();
            if (institutional != null && institutional.flows() != null && !institutional.flows().isEmpty()) {
                dataSnapshot.put("institutional", institutional);
            }
        }

        PortfolioSummary portfolio = fetchPortfolio();
        if (portfolio != null && portfolio.positions() != null && !portfolio.positions().isEmpty()) {
            dataSnapshot.put("portfolio", portfolio);
        }

        String prompt = buildPrompt(market, reportDate, dataSnapshot);
        Optional<String> aiText = geminiClient.generateText(prompt);

        String contentMd;
        String generatedBy;
        if (aiText.isPresent()) {
            contentMd = aiText.get();
            generatedBy = "GEMINI";
        } else {
            contentMd = buildTemplateReport(market, reportDate, indices, keyQuotes, institutional, portfolio);
            generatedBy = "TEMPLATE";
        }

        return reportRepo.upsert(reportDate, market, contentMd, dataSnapshot, generatedBy);
    }

    @Scheduled(cron = "0 35 16 * * MON-FRI", zone = "Asia/Taipei")
    public void scheduledTwReport() {
        if (!"live".equalsIgnoreCase(mode)) {
            return;
        }
        try {
            log.info("Running scheduled TW daily report generation...");
            DailyReport r = generate("TW");
            log.info("Generated TW daily report for {} via {}", r.reportDate(), r.generatedBy());
        } catch (Exception e) {
            log.warn("Scheduled TW daily report generation failed: {}", e.toString());
        }
    }

    @Scheduled(cron = "0 0 8 * * TUE-SAT", zone = "Asia/Taipei")
    public void scheduledUsReport() {
        if (!"live".equalsIgnoreCase(mode)) {
            return;
        }
        try {
            log.info("Running scheduled US daily report generation...");
            DailyReport r = generate("US");
            log.info("Generated US daily report for {} via {}", r.reportDate(), r.generatedBy());
        } catch (Exception e) {
            log.warn("Scheduled US daily report generation failed: {}", e.toString());
        }
    }

    private MarketsOverview fetchIndices() {
        if (marketSync.isEmpty()) {
            return null;
        }
        try {
            return marketSync.get().getOverview();
        } catch (Exception e) {
            log.debug("Could not fetch indices overview for report: {}", e.toString());
            return null;
        }
    }

    private List<Quote> fetchKeyQuotes(List<String> symbols) {
        List<Quote> quotes = new ArrayList<>();
        for (String sym : symbols) {
            try {
                Quote q = router.resolveQuote(sym, false);
                if (q != null) {
                    quotes.add(q);
                }
            } catch (Exception e) {
                log.debug("Quote unavailable for {} during report generation: {}", sym, e.toString());
            }
        }
        return quotes;
    }

    private InstitutionalResponse fetchTwInstitutional() {
        try {
            return analyticsService.institutional("2330.TW", 5);
        } catch (Exception e) {
            log.debug("Could not fetch 2330.TW institutional flows for report: {}", e.toString());
            return null;
        }
    }

    private PortfolioSummary fetchPortfolio() {
        try {
            return positionService.getPortfolio(false);
        } catch (Exception e) {
            log.debug("Could not fetch portfolio summary for report: {}", e.toString());
            return null;
        }
    }

    private String buildPrompt(String market, LocalDate reportDate, Map<String, Object> dataSnapshot) {
        String snapshotJson;
        try {
            snapshotJson = mapper.writerWithDefaultPrettyPrinter().writeValueAsString(dataSnapshot);
        } catch (JsonProcessingException e) {
            snapshotJson = dataSnapshot.toString();
        }

        String title = "TW".equals(market) ? "台股每日盤後總結算報告" : "美股每日收盤總結算報告";
        String sections = "TW".equals(market)
                ? """
                  1. **市場概況**：摘要台灣指數（加權、櫃買、電子、金融）與美股/國際指數的收盤表現。
                  2. **重點權值股表現**：針對快照中的台股重點個股（價格、漲跌幅、成交量）進行整理與觀察。
                  3. **法人籌碼動向**：依據快照中的三大法人買賣超數據（若有），分析外資、投信、自營商近期動向。
                  4. **庫存持股影響**：若快照中包含使用者庫存資料，簡要說明今日損益與主要持股表現；若無則註明目前無庫存紀錄。
                  5. **觀察重點與風險提示**：提出 2-3 點基於現有數據的客觀觀察方向。
                  6. **免責聲明**：清楚註明本報告僅供參考，不構成任何投資建議。
                  """
                : """
                  1. **美股大盤概況**：摘要美股主要指數（S&P 500、NASDAQ、道瓊、費城半導體）與國際股市表現。
                  2. **重點科技與權值股表現**：針對快照中的美股重點個股（價格、漲跌幅、成交量）進行整理與觀察。
                  3. **對隔日台股可能連動影響**：依據費半、科技股與大盤走勢，客觀分析對台灣電子權值股之潛在影響。
                  4. **庫存持股影響**：若快照中包含使用者庫存資料，簡要說明今日損益與相關持股表現；若無則註明目前無庫存紀錄。
                  5. **觀察重點與風險提示**：提出 2-3 點基於現有數據的客觀觀察方向。
                  6. **免責聲明**：清楚註明本報告僅供參考，不構成任何投資建議。
                  """;

        return """
                你是一位專業的金融市場分析師，請使用**繁體中文**與**乾淨的 Markdown 格式**撰寫「%s（%s）」。

                嚴格規則：
                - **僅能根據下方提供的真實 JSON 資料快照進行分析，嚴禁編造、臆測或補充任何快照中不存在的數字或事件。**
                - 若某項資料在快照中缺漏或為空，請明確註明「今日暫無資料」，不可自行填補數字。
                - 保持客觀、精簡、條理分明，適度使用表格或條列式呈現。

                報告架構：
                %s

                真實資料快照（JSON）：
                ```json
                %s
                ```
                """.formatted(title, reportDate, sections, snapshotJson);
    }

    private String buildTemplateReport(String market, LocalDate reportDate,
                                       MarketsOverview indices, List<Quote> keyQuotes,
                                       InstitutionalResponse institutional, PortfolioSummary portfolio) {
        StringBuilder sb = new StringBuilder();
        String title = "TW".equals(market) ? "台股每日總結算報告" : "美股每日總結算報告";
        sb.append("# ").append(title).append("（").append(reportDate).append("）\n\n");
        sb.append("> 本報告由系統模板依據當日真實資料快照自動彙整。\n\n");

        sb.append("## 1. 市場指數概況\n\n");
        if (indices != null) {
            if ("TW".equals(market)) {
                appendIndicesTable(sb, "台灣指數", indices.tw());
                appendIndicesTable(sb, "美股參考指數", indices.us());
                appendIndicesTable(sb, "國際主要指數", indices.intl());
            } else {
                appendIndicesTable(sb, "美股指數", indices.us());
                appendIndicesTable(sb, "國際主要指數", indices.intl());
                appendIndicesTable(sb, "台灣指數參考", indices.tw());
            }
        } else {
            sb.append("- 今日暫無指數快照資料。\n\n");
        }

        sb.append("## 2. 重點個股行情\n\n");
        if (keyQuotes != null && !keyQuotes.isEmpty()) {
            sb.append("| 代號 | 現價 | 漲跌 | 漲跌幅 | 成交量 | 來源 |\n");
            sb.append("|------|------|------|--------|--------|------|\n");
            for (Quote q : keyQuotes) {
                sb.append(String.format(Locale.ROOT, "| %s | %.2f | %+.2f | %+.2f%% | %,d | %s |\n",
                        q.symbol(), q.price(), q.change(), q.changePercent(), q.volume(), q.source()));
            }
            sb.append("\n");
        } else {
            sb.append("- 今日暫無重點個股報價資料。\n\n");
        }

        if ("TW".equals(market)) {
            sb.append("## 3. 法人籌碼動向（2330.TW 近五日）\n\n");
            if (institutional != null && institutional.flows() != null && !institutional.flows().isEmpty()) {
                sb.append("| 日期 | 外資淨買賣超 | 投信淨買賣超 | 自營商淨買賣超 | 合計 |\n");
                sb.append("|------|--------------|--------------|----------------|------|\n");
                for (InstitutionalFlow f : institutional.flows()) {
                    sb.append(String.format(Locale.ROOT, "| %s | %+,d | %+,d | %+,d | %+,d |\n",
                            f.date(), f.foreignNet(), f.trustNet(), f.dealerNet(), f.totalNet()));
                }
                sb.append("\n");
            } else {
                sb.append("- 今日暫無三大法人籌碼資料。\n\n");
            }
        }

        sb.append("## ").append("TW".equals(market) ? "4" : "3").append(". 庫存持股概況\n\n");
        if (portfolio != null && portfolio.positions() != null && !portfolio.positions().isEmpty()) {
            sb.append(String.format(Locale.ROOT,
                    "- 總市值：`%.2f` ｜ 總成本：`%.2f` ｜ 今日損益：`%+.2f`（`%+.2f%%`）｜ 未實現損益：`%+.2f`（`%+.2f%%`）\n",
                    portfolio.totalMarketValue(), portfolio.totalCost(),
                    portfolio.todayPnl(), portfolio.todayPnlPercent(),
                    portfolio.unrealizedPnl(), portfolio.unrealizedPnlPercent()));
            sb.append(String.format(Locale.ROOT,
                    "- 獲利檔數：`%d`（`%+.2f`）｜ 虧損檔數：`%d`（`%+.2f`）\n\n",
                    portfolio.winningCount(), portfolio.winningAmount(),
                    portfolio.losingCount(), portfolio.losingAmount()));
            sb.append("| 代號 | 名稱 | 持股數 | 均價 | 現價 | 未實現損益 | 報酬率 |\n");
            sb.append("|------|------|--------|------|------|------------|--------|\n");
            for (PositionItem p : portfolio.positions()) {
                sb.append(String.format(Locale.ROOT, "| %s | %s | %,d | %.2f | %.2f | %+.2f | %+.2f%% |\n",
                        p.symbol(), p.name(), p.quantity(), p.avgCost(), p.currentPrice(),
                        p.unrealizedPnl(), p.unrealizedPnlPercent()));
            }
            sb.append("\n");
        } else {
            sb.append("- 目前無庫存持股紀錄。\n\n");
        }

        sb.append("---\n");
        sb.append("**免責聲明**：本報告所載之行情、籌碼與損益資料僅供資訊參考，不構成任何買賣建議或投資要約，投資人應自行評估風險並自負盈虧。\n");
        return sb.toString();
    }

    private static void appendIndicesTable(StringBuilder sb, String heading, List<MarketIndex> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        sb.append("### ").append(heading).append("\n\n");
        sb.append("| 指數 | 代號 | 點數 | 漲跌 | 漲跌幅 |\n");
        sb.append("|------|------|------|------|--------|\n");
        for (MarketIndex idx : list) {
            sb.append(String.format(Locale.ROOT, "| %s | %s | %.2f | %+.2f | %+.2f%% |\n",
                    idx.name(), idx.symbol(), idx.price(), idx.change(), idx.changePercent()));
        }
        sb.append("\n");
    }

    private static String requireMarket(String rawMarket) {
        String m = rawMarket == null ? "" : rawMarket.trim().toUpperCase(Locale.ROOT);
        if (!"TW".equals(m) && !"US".equals(m)) {
            throw ApiException.validation(List.of(new FieldIssue("market", "must be TW or US")));
        }
        return m;
    }
}
