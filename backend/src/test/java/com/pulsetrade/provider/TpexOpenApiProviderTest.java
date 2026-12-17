package com.pulsetrade.provider;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import org.junit.jupiter.api.Test;

class TpexOpenApiProviderTest {
    private final TpexOpenApiProvider provider = new TpexOpenApiProvider(new ObjectMapper());

    @Test
    void parsesMainboardQuotesWithLatesAskPriceTypoRocDateAndSkipsMalformedRows() {
        String json = """
                [
                  {
                    "Date": "1151130",
                    "SecuritiesCompanyCode": "6488",
                    "CompanyName": "環球晶",
                    "Close": "415.00",
                    "Change": "+5.00",
                    "Open": "410.00",
                    "High": "418.00",
                    "Low": "409.50",
                    "TradingShares": "1,234,000",
                    "LatestBidPrice": "414.50",
                    "LatesAskPrice": "415.50"
                  },
                  {
                    "Date": "1151130",
                    "SecuritiesCompanyCode": "00679B",
                    "CompanyName": "元大美債20年",
                    "Close": "30.25",
                    "Change": "-0.15",
                    "Open": "30.40",
                    "High": "30.45",
                    "Low": "30.20",
                    "TradingShares": "50,000",
                    "LatestBidPrice": "30.24",
                    "LatesAskPrice": "30.26"
                  },
                  {
                    "Date": "1151130",
                    "SecuritiesCompanyCode": "9999",
                    "CompanyName": "MalformedRow",
                    "Close": "---",
                    "Change": "---"
                  }
                ]
                """;

        var result = provider.parseMainboardQuotes(json);
        assertThat(result).hasSize(2);

        var first = result.get(0);
        assertThat(first.stock().symbol()).isEqualTo("6488.TWO");
        assertThat(first.stock().market()).isEqualTo("TPEX");
        assertThat(first.stock().type()).isEqualTo("STOCK");
        assertThat(first.quote().price()).isEqualTo(415.0);
        assertThat(first.quote().bid()).isEqualTo(414.5);
        assertThat(first.quote().ask()).isEqualTo(415.5);
        assertThat(first.quote().spread()).isEqualTo(1.0);
        assertThat(first.quote().prevClose()).isEqualTo(410.0);
        assertThat(first.quote().volume()).isEqualTo(1_234_000L);
        assertThat(first.quote().source()).isEqualTo("CLOSE");
        assertThat(first.quote().stale()).isFalse();

        Instant expectedTs = LocalDate.of(2026, 11, 30).atTime(13, 30)
                .atZone(ZoneId.of("Asia/Taipei")).toInstant();
        assertThat(first.quote().timestamp()).isEqualTo(expectedTs);

        var etf = result.get(1);
        assertThat(etf.stock().symbol()).isEqualTo("00679B.TWO");
        assertThat(etf.stock().type()).isEqualTo("ETF");
    }

    @Test
    void trimsLeadingWhitespaceInFieldNamesAndValuesAndContinuesOnMissingFields() {
        String json = """
                [
                  {
                    " Date": " 1151215 ",
                    " SecuritiesCompanyCode ": " 3491 ",
                    " CompanyName": " 昇達科 ",
                    " Close ": " 1,620.00 ",
                    " Change": "+15.00",
                    " Open": "1,605.00",
                    " High": "1,635.00",
                    " Low": "1,600.00",
                    " TradingShares": " 210,000 ",
                    " LatestBidPrice": " 1,615.00 ",
                    " LatesAskPrice ": " 1,625.00 "
                  },
                  {
                    "Date": "1151215",
                    "SecuritiesCompanyCode": "",
                    "CompanyName": "MissingCode",
                    "Close": "100.00"
                  },
                  {
                    "Date": "1151215",
                    "SecuritiesCompanyCode": "8069",
                    "CompanyName": "元太",
                    "Close": "295.00",
                    "LatesAskPrice": "295.50"
                  }
                ]
                """;

        var result = provider.parseMainboardQuotes(json);
        assertThat(result).hasSize(2);

        var first = result.get(0);
        assertThat(first.stock().symbol()).isEqualTo("3491.TWO");
        assertThat(first.stock().name()).isEqualTo("昇達科");
        assertThat(first.stock().market()).isEqualTo("TPEX");
        assertThat(first.quote().price()).isEqualTo(1620.0);
        assertThat(first.quote().bid()).isEqualTo(1615.0);
        assertThat(first.quote().ask()).isEqualTo(1625.0);
        assertThat(first.quote().volume()).isEqualTo(210_000L);

        Instant expectedTs = LocalDate.of(2026, 12, 15).atTime(13, 30)
                .atZone(ZoneId.of("Asia/Taipei")).toInstant();
        assertThat(first.quote().timestamp()).isEqualTo(expectedTs);

        assertThat(result.get(1).stock().symbol()).isEqualTo("8069.TWO");
        assertThat(result.get(1).quote().ask()).isEqualTo(295.5);
    }

    @Test
    void convertsRocDatesAndRejectsInvalidDates() {
        Instant dec15 = LocalDate.of(2026, 12, 15).atTime(13, 30)
                .atZone(ZoneId.of("Asia/Taipei")).toInstant();
        assertThat(TpexOpenApiProvider.parseRocDate("1151215")).contains(dec15);
        assertThat(TpexOpenApiProvider.parseRocDate(" 115/12/15 ")).contains(dec15);
        assertThat(TpexOpenApiProvider.parseRocDate("1159999")).isEmpty();
        assertThat(TpexOpenApiProvider.parseRocDate("")).isEmpty();
    }

    @Test
    void parsesTpexIndexLatestRow() {
        String json = """
                [
                  {"Date":"20261129","Open":"250.00","High":"252.00","Low":"249.00","Close":"251.00","Change":"1.00"},
                  {"Date":"20261130","Open":"251.50","High":"255.00","Low":"251.00","Close":"254.00","Change":"3.00"}
                ]
                """;
        var idx = provider.parseTpexIndex(json);
        assertThat(idx).isPresent();
        assertThat(idx.get().symbol()).isEqualTo("^TWOII");
        assertThat(idx.get().region()).isEqualTo("tw");
        assertThat(idx.get().price()).isEqualTo(254.0);
        assertThat(idx.get().change()).isEqualTo(3.0);
        assertThat(idx.get().prevClose()).isEqualTo(251.0);
    }
}
