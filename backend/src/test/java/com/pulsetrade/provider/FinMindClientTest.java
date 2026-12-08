package com.pulsetrade.provider;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class FinMindClientTest {
    private final ProviderQuotaService quota = new ProviderQuotaService(null);
    private final FinMindClient client = new FinMindClient(null, new ObjectMapper(), quota, "", 550, 250);

    @Test
    void parsesDailyCandlesAndSortsAscending() {
        String json = """
                {
                  "msg": "success",
                  "status": 200,
                  "data": [
                    {
                      "date": "2026-11-28",
                      "stock_id": "2330",
                      "Trading_Volume": 25000000,
                      "open": 1040.0,
                      "max": 1055.0,
                      "min": 1035.0,
                      "close": 1050.0
                    },
                    {
                      "date": "2026-11-27",
                      "stock_id": "2330",
                      "Trading_Volume": 20000000,
                      "open": 1030.0,
                      "max": 1045.0,
                      "min": 1025.0,
                      "close": 1040.0
                    }
                  ]
                }
                """;

        var candles = client.parseDailyCandles(json);
        assertThat(candles).hasSize(2);
        assertThat(candles.get(0).timestamp()).isEqualTo(Instant.parse("2026-11-27T00:00:00Z"));
        assertThat(candles.get(0).close()).isEqualTo(1040.0);
        assertThat(candles.get(1).timestamp()).isEqualTo(Instant.parse("2026-11-28T00:00:00Z"));
        assertThat(candles.get(1).high()).isEqualTo(1055.0);
        assertThat(candles.get(1).volume()).isEqualTo(25_000_000L);
    }

    @Test
    void stripsTaiwanSuffixes() {
        assertThat(FinMindClient.stripTaiwanSuffix("2330.TW")).isEqualTo("2330");
        assertThat(FinMindClient.stripTaiwanSuffix("6488.TWO")).isEqualTo("6488");
        assertThat(FinMindClient.stripTaiwanSuffix("006208.tw")).isEqualTo("006208");
    }

    @Test
    void handlesStatus402AsQuotaExhausted() {
        String json = "{\"status\":402,\"msg\":\"Payment Required\",\"data\":[]}";
        var candles = client.parseDailyCandles(json);
        assertThat(candles).isEmpty();
        assertThat(quota.remaining("finmind", 250)).isZero();
    }

    @Test
    void aggregatesInstitutionalInvestorsByDate() {
        String json = """
                {
                  "msg": "success",
                  "status": 200,
                  "data": [
                    {"date": "2026-11-28", "stock_id": "2330", "name": "Foreign_Investor", "buy": 15000000, "sell": 10000000},
                    {"date": "2026-11-28", "stock_id": "2330", "name": "Foreign_Dealer_Self", "buy": 500000, "sell": 200000},
                    {"date": "2026-11-28", "stock_id": "2330", "name": "Investment_Trust", "buy": 2000000, "sell": 500000},
                    {"date": "2026-11-28", "stock_id": "2330", "name": "Dealer_self", "buy": 800000, "sell": 1000000},
                    {"date": "2026-11-28", "stock_id": "2330", "name": "Dealer_Hedging", "buy": 400000, "sell": 900000},
                    {"date": "2026-11-27", "stock_id": "2330", "name": "Foreign_Investor", "buy": 8000000, "sell": 9000000},
                    {"date": "2026-11-27", "stock_id": "2330", "name": "Investment_Trust", "buy": 1000000, "sell": 200000}
                  ]
                }
                """;

        var flows = client.parseInstitutional(json);
        assertThat(flows).hasSize(2);

        // Sorted ascending: 2026-11-27 first
        var day1 = flows.get(0);
        assertThat(day1.date()).isEqualTo("2026-11-27");
        assertThat(day1.foreignNet()).isEqualTo(-1_000_000L);
        assertThat(day1.trustNet()).isEqualTo(800_000L);
        assertThat(day1.dealerNet()).isZero();
        assertThat(day1.totalNet()).isEqualTo(-200_000L);
        assertThat(day1.totalBuy()).isEqualTo(9_000_000L);
        assertThat(day1.totalSell()).isEqualTo(9_200_000L);

        // 2026-11-28: Foreign_Investor (+5M) + Foreign_Dealer_Self (+300k) = +5.3M
        //             Investment_Trust (+1.5M)
        //             Dealer_self (-200k) + Dealer_Hedging (-500k) = -700k
        var day2 = flows.get(1);
        assertThat(day2.date()).isEqualTo("2026-11-28");
        assertThat(day2.foreignNet()).isEqualTo(5_300_000L);
        assertThat(day2.trustNet()).isEqualTo(1_500_000L);
        assertThat(day2.dealerNet()).isEqualTo(-700_000L);
        assertThat(day2.totalNet()).isEqualTo(6_100_000L);
        assertThat(day2.totalBuy()).isEqualTo(18_700_000L);
        assertThat(day2.totalSell()).isEqualTo(12_600_000L);
    }

    @Test
    void parsesMonthRevenueWithYoyAndMom() {
        String json = """
                {
                  "msg": "success",
                  "status": 200,
                  "data": [
                    {"date": "2025-11-01", "stock_id": "2330", "revenue_year": 2025, "revenue_month": 10, "revenue": 200000000000},
                    {"date": "2026-10-01", "stock_id": "2330", "revenue_year": 2026, "revenue_month": 9,  "revenue": 250000000000},
                    {"date": "2026-11-01", "stock_id": "2330", "revenue_year": 2026, "revenue_month": 10, "revenue": 275000000000}
                  ]
                }
                """;

        var revenues = client.parseMonthRevenue(json);
        assertThat(revenues).hasSize(3);

        assertThat(revenues.get(0).yearMonth()).isEqualTo("2025-10");
        assertThat(revenues.get(0).yoyPercent()).isNull();
        assertThat(revenues.get(0).momPercent()).isNull();

        assertThat(revenues.get(1).yearMonth()).isEqualTo("2026-09");
        assertThat(revenues.get(1).yoyPercent()).isNull();
        assertThat(revenues.get(1).momPercent()).isNull();

        // 2026-10: YoY = (275 - 200) / 200 = +37.5%, MoM = (275 - 250) / 250 = +10.0%
        var oct2026 = revenues.get(2);
        assertThat(oct2026.yearMonth()).isEqualTo("2026-10");
        assertThat(oct2026.revenue()).isEqualTo(275_000_000_000L);
        assertThat(oct2026.yoyPercent()).isCloseTo(37.5, within(0.01));
        assertThat(oct2026.momPercent()).isCloseTo(10.0, within(0.01));
    }

    @Test
    void pivotsFinancialStatementsIntoQuarterlyMargins() {
        String json = """
                {
                  "msg": "success",
                  "status": 200,
                  "data": [
                    {"date": "2026-09-30", "stock_id": "2330", "type": "Revenue",          "value": 800000000000.0},
                    {"date": "2026-09-30", "stock_id": "2330", "type": "GrossProfit",      "value": 460000000000.0},
                    {"date": "2026-09-30", "stock_id": "2330", "type": "OperatingIncome",  "value": 380000000000.0},
                    {"date": "2026-09-30", "stock_id": "2330", "type": "IncomeAfterTaxes", "value": 320000000000.0},
                    {"date": "2026-09-30", "stock_id": "2330", "type": "EPS",              "value": 12.54},
                    {"date": "2026-06-30", "stock_id": "2330", "type": "Revenue",          "value": 700000000000.0},
                    {"date": "2026-06-30", "stock_id": "2330", "type": "GrossProfit",      "value": 385000000000.0},
                    {"date": "2026-06-30", "stock_id": "2330", "type": "EPS",              "value": 10.20},
                    {"date": "2026-09-30", "stock_id": "2330", "type": "OtherIgnoredLine", "value": 999.0}
                  ]
                }
                """;

        var quarters = client.parseFinancials(json);
        assertThat(quarters).hasSize(2);

        var q2 = quarters.get(0);
        assertThat(q2.quarter()).isEqualTo("2026Q2");
        assertThat(q2.revenue()).isEqualTo(700_000_000_000.0);
        assertThat(q2.grossMargin()).isCloseTo(55.0, within(0.01));
        assertThat(q2.operatingMargin()).isNull();
        assertThat(q2.netMargin()).isNull();
        assertThat(q2.eps()).isCloseTo(10.20, within(0.01));

        var q3 = quarters.get(1);
        assertThat(q3.quarter()).isEqualTo("2026Q3");
        assertThat(q3.revenue()).isEqualTo(800_000_000_000.0);
        assertThat(q3.grossMargin()).isCloseTo(57.5, within(0.01));
        assertThat(q3.operatingMargin()).isCloseTo(47.5, within(0.01));
        assertThat(q3.netMargin()).isCloseTo(40.0, within(0.01));
        assertThat(q3.eps()).isCloseTo(12.54, within(0.01));
    }

    @Test
    void parsesPerPbrDividendsAndShareholding() {
        String perJson = """
                {"status":200,"data":[
                  {"date":"2026-11-28","PER":22.456,"PBR":6.812,"dividend_yield":1.524}
                ]}
                """;
        var per = client.parsePerPbr(perJson);
        assertThat(per).hasSize(1);
        assertThat(per.get(0).pe()).isEqualTo(22.46);
        assertThat(per.get(0).pb()).isEqualTo(6.81);
        assertThat(per.get(0).dividendYield()).isEqualTo(1.52);

        String divJson = """
                {"status":200,"data":[
                  {"date":"2025-03-18","CashEarningsDistribution":4.0,"CashStatutorySurplus":0.5,"StockEarningsDistribution":0.0,"StockStatutorySurplus":0.0},
                  {"date":"2025-06-12","CashEarningsDistribution":4.5,"CashStatutorySurplus":0.0,"StockEarningsDistribution":0.5,"StockStatutorySurplus":0.25}
                ]}
                """;
        var divs = client.parseDividends(divJson);
        assertThat(divs).hasSize(1);
        assertThat(divs.get(0).year()).isEqualTo(2025);
        assertThat(divs.get(0).cashDividend()).isCloseTo(9.0, within(0.0001));
        assertThat(divs.get(0).stockDividend()).isCloseTo(0.75, within(0.0001));

        String holdJson = """
                {"status":200,"data":[
                  {"date":"2026-11-28","ForeignInvestmentSharesRatio":73.45,"ForeignInvestmentRemainRatio":26.55}
                ]}
                """;
        var holds = client.parseShareholding(holdJson);
        assertThat(holds).hasSize(1);
        assertThat(holds.get(0).foreignRatio()).isEqualTo(73.45);
        assertThat(holds.get(0).remainingRatio()).isEqualTo(26.55);
    }

    @Test
    void returnsEmptyGracefullyOnNonTaiwanSymbolOrInvalidJson() {
        assertThat(client.fetchInstitutional("AAPL", LocalDate.now().minusDays(30))).isEmpty();
        assertThat(client.fetchMonthRevenue("^GSPC", LocalDate.now().minusMonths(12))).isEmpty();
        assertThat(client.fetchStockNews("AAPL", LocalDate.now().minusDays(14))).isEmpty();
        assertThat(client.fetchDividendEvents("AAPL", LocalDate.now().minusMonths(18))).isEmpty();
        assertThat(client.parseInstitutional("not-json")).isEmpty();
        assertThat(client.parseFinancials("")).isEmpty();
        assertThat(client.parseStockNews("not-json")).isEmpty();
        assertThat(client.parseDividendEvents("")).isEmpty();
    }

    @Test
    void parsesStockNewsSortedDescendingAndSkipsBlankTitles() {
        String json = """
                {
                  "msg": "success",
                  "status": 200,
                  "data": [
                    {"date": "2026-12-01 09:00:00", "title": "台積電法說報喜", "source": "經濟日報", "link": "https://example.com/1"},
                    {"date": "2026-12-05 10:30:00", "title": "先進製程需求強勁", "source": "工商時報", "link": "https://example.com/2"},
                    {"date": "2026-12-03 08:00:00", "title": "", "source": "忽略", "link": ""}
                  ]
                }
                """;

        var news = client.parseStockNews(json);
        assertThat(news).hasSize(2);
        assertThat(news.get(0).date()).isEqualTo("2026-12-05 10:30:00");
        assertThat(news.get(0).title()).isEqualTo("先進製程需求強勁");
        assertThat(news.get(0).source()).isEqualTo("工商時報");
        assertThat(news.get(0).link()).isEqualTo("https://example.com/2");
        assertThat(news.get(1).date()).isEqualTo("2026-12-01 09:00:00");
    }

    @Test
    void parsesDividendEventsPreferringCashExDividendTradingDate() {
        String json = """
                {
                  "msg": "success",
                  "status": 200,
                  "data": [
                    {
                      "date": "2025-06-01",
                      "CashExDividendTradingDate": "2025-06-12",
                      "CashEarningsDistribution": 4.0,
                      "CashStatutorySurplus": 0.5
                    },
                    {
                      "date": "2025-09-18",
                      "CashExDividendTradingDate": "",
                      "CashEarningsDistribution": 4.5,
                      "CashStatutorySurplus": 0.0
                    },
                    {
                      "date": "2025-10-01",
                      "CashExDividendTradingDate": "2025-10-15",
                      "CashEarningsDistribution": 0.0,
                      "CashStatutorySurplus": 0.0
                    }
                  ]
                }
                """;

        var events = client.parseDividendEvents(json);
        assertThat(events).hasSize(2);
        assertThat(events.get(0).exDate()).isEqualTo("2025-09-18");
        assertThat(events.get(0).year()).isEqualTo(2025);
        assertThat(events.get(0).month()).isEqualTo(9);
        assertThat(events.get(0).cashDividend()).isCloseTo(4.5, within(0.0001));

        assertThat(events.get(1).exDate()).isEqualTo("2025-06-12");
        assertThat(events.get(1).year()).isEqualTo(2025);
        assertThat(events.get(1).month()).isEqualTo(6);
        assertThat(events.get(1).cashDividend()).isCloseTo(4.5, within(0.0001));
    }
}
