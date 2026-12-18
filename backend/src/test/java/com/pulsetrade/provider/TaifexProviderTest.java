package com.pulsetrade.provider;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.MarketIndex;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class TaifexProviderTest {
    private final TaifexProvider provider = new TaifexProvider(new ObjectMapper());

    @Test
    void parsesNearMonthTxfFuturesSkippingSpotRow() {
        String json = """
                {
                  "RtCode": "0",
                  "RtMsg": "",
                  "RtData": {
                    "QuoteList": [
                      {
                        "SymbolID": "TXF-S",
                        "DispCName": "臺指現貨",
                        "Status": "TC",
                        "CLastPrice": "38267.23",
                        "CRefPrice": "36866.52",
                        "CDiff": "1400.71",
                        "CDiffRate": "3.80"
                      },
                      {
                        "SymbolID": "TXFA7-F",
                        "DispCName": "臺指期017",
                        "Status": "TC",
                        "COpenPrice": "38089.00",
                        "CHighPrice": "38575.00",
                        "CLowPrice": "37651.00",
                        "CLastPrice": "38529.00",
                        "CRefPrice": "36914.00",
                        "CTotalVolume": "101437",
                        "CDate": "20261217",
                        "CTime": "134459",
                        "CDiff": "1615.00",
                        "CDiffRate": "4.38"
                      }
                    ]
                  }
                }
                """;

        Optional<MarketIndex> res = provider.parseNearMonthQuote(json, "TXF", "台指期貨");
        assertThat(res).isPresent();
        MarketIndex idx = res.get();
        assertThat(idx.symbol()).isEqualTo("TXF");
        assertThat(idx.name()).isEqualTo("台指期貨");
        assertThat(idx.region()).isEqualTo("tw");
        assertThat(idx.price()).isEqualTo(38529.0);
        assertThat(idx.change()).isEqualTo(1615.0);
        assertThat(idx.changePercent()).isEqualTo(4.38);
        assertThat(idx.prevClose()).isEqualTo(36914.0);
        assertThat(idx.volume()).isEqualTo(101437L);
        assertThat(idx.source()).isEqualTo("CLOSE");
        assertThat(idx.stale()).isFalse();
    }

    @Test
    void handlesEmptyOrMalformedResponseGracefully() {
        assertThat(provider.parseNearMonthQuote("", "TXF-N", "台指電子盤")).isEmpty();
        assertThat(provider.parseNearMonthQuote("not-json", "TXF-N", "台指電子盤")).isEmpty();
        assertThat(provider.parseNearMonthQuote("{\"RtCode\":\"1\"}", "TXF-N", "台指電子盤")).isEmpty();
    }
}
