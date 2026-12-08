package com.pulsetrade.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.pulsetrade.market.MarketSyncService;
import com.pulsetrade.model.Models.DailyReport;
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
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;

class ReportServiceTest {
    private DailyReportRepository reportRepo;
    private GeminiClient geminiClient;
    private MarketSyncService marketSync;
    private MarketDataRouter router;
    private AnalyticsService analyticsService;
    private PositionService positionService;
    private ReportService service;

    @BeforeEach
    void setUp() {
        reportRepo = mock(DailyReportRepository.class);
        geminiClient = mock(GeminiClient.class);
        marketSync = mock(MarketSyncService.class);
        router = mock(MarketDataRouter.class);
        analyticsService = mock(AnalyticsService.class);
        positionService = mock(PositionService.class);

        ObjectMapper mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        service = new ReportService(
                reportRepo, geminiClient, Optional.of(marketSync),
                router, analyticsService, positionService, mapper, "live");

        Instant now = Instant.now();
        MarketsOverview overview = new MarketsOverview(
                now,
                List.of(new MarketIndex("^TWII", "加權指數", "tw", 22500.0, 150.0, 0.67,
                        22400.0, 22550.0, 22380.0, 22350.0, 350_000L, now, "TWSE", false)),
                List.of(new MarketIndex("SPX", "S&P 500", "us", 5900.0, 25.0, 0.43,
                        5880.0, 5910.0, 5870.0, 5875.0, 0L, now, "TWELVEDATA", false)),
                List.of()
        );
        when(marketSync.getOverview()).thenReturn(overview);

        when(router.resolveQuote(eq("2330.TW"), eq(false))).thenReturn(
                new Quote("2330.TW", 1L, now, 1050.0, 1045.0, 1055.0, 10.0,
                        5, 5, 1040.0, 1055.0, 1035.0, 1030.0, 20.0, 1.94, 30_000L, 0L, "TWD", "LIVE", false));
        when(router.resolveQuote(eq("AAPL"), eq(false))).thenReturn(
                new Quote("AAPL", 1L, now, 230.0, 229.9, 230.1, 0.2,
                        100, 100, 228.0, 231.0, 227.5, 227.0, 3.0, 1.32, 50_000_000L, 0L, "USD", "LIVE", false));

        when(analyticsService.institutional(eq("2330.TW"), anyInt())).thenReturn(
                new InstitutionalResponse("2330.TW", "FINMIND", 1, List.of(
                        new InstitutionalFlow("2026-12-07", 12_000_000L, 1_500_000L, 500_000L, 14_000_000L, 20_000_000L, 6_000_000L)
                )));

        when(positionService.getPortfolio(false)).thenReturn(new PortfolioSummary(
                now, 1_050_000.0, 900_000.0, 20_000.0, 1.94, 146_000.0, 16.22, 0.0,
                1, 146_000.0, 0, 0.0,
                List.of(new PositionItem("2330.TW", "台積電", "TWSE", "TWD", 1000L, 900.0, 1050.0, 1030.0,
                        1_050_000.0, 900_000.0, 20_000.0, 1.94, 146_000.0, 16.22, 0.0))
        ));

        when(reportRepo.upsert(any(LocalDate.class), anyString(), anyString(), any(), anyString()))
                .thenAnswer(inv -> new DailyReport(
                        1L,
                        inv.getArgument(0, LocalDate.class).toString(),
                        inv.getArgument(1),
                        inv.getArgument(2),
                        inv.getArgument(3),
                        inv.getArgument(4),
                        Instant.now()
                ));
    }

    @Test
    void usesGeminiWhenAvailableAndSavesSnapshot() {
        String geminiMd = "# 台股盤後總結算報告\n\n加權指數收在 22500.00 點。";
        when(geminiClient.generateText(anyString())).thenReturn(Optional.of(geminiMd));

        DailyReport report = service.generate("TW");

        assertThat(report.market()).isEqualTo("TW");
        assertThat(report.generatedBy()).isEqualTo("GEMINI");
        assertThat(report.contentMd()).isEqualTo(geminiMd);
        assertThat(report.dataSnapshot()).isInstanceOf(Map.class);

        @SuppressWarnings("unchecked")
        Map<String, Object> snapshot = (Map<String, Object>) report.dataSnapshot();
        assertThat(snapshot).containsKeys("reportDate", "market", "indices", "keyQuotes", "institutional", "portfolio");

        ArgumentCaptor<String> promptCaptor = ArgumentCaptor.forClass(String.class);
        verify(geminiClient).generateText(promptCaptor.capture());
        assertThat(promptCaptor.getValue()).contains("2330.TW").contains("嚴禁編造");
    }

    @Test
    void fallsBackToTemplateWhenGeminiReturnsEmpty() {
        when(geminiClient.generateText(anyString())).thenReturn(Optional.empty());

        DailyReport report = service.generate("US");

        assertThat(report.market()).isEqualTo("US");
        assertThat(report.generatedBy()).isEqualTo("TEMPLATE");
        assertThat(report.contentMd())
                .contains("美股每日總結算報告")
                .contains("S&P 500")
                .contains("AAPL")
                .contains("免責聲明");
    }

    @Test
    void rejectsInvalidMarketParameter() {
        assertThatThrownBy(() -> service.generate("JP"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).status()).isEqualTo(HttpStatus.BAD_REQUEST));
    }
}
