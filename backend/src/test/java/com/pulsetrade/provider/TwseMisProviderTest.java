package com.pulsetrade.provider;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Stock;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class TwseMisProviderTest {
    private static final class MutableClock extends Clock {
        final AtomicReference<Instant> now;
        MutableClock(Instant start) { this.now = new AtomicReference<>(start); }
        void advanceSeconds(long s) { now.set(now.get().plusSeconds(s)); }
        @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now.get(); }
    }

    @Test
    void parsesLiveQuoteAndFiveLevelDepthAndRefFallbackWhenZIsDash() {
        MutableClock clock = new MutableClock(Instant.parse("2026-11-30T02:00:00Z"));
        TwseMisProvider provider = new TwseMisProvider(null, new ObjectMapper(), clock);

        Stock tsmc = new Stock("2330.TW", "台積電", "STOCK", "TWSE", "TWD", 0, 2, new BigDecimal("1050"), "TWSE");
        Stock gw = new Stock("6488.TWO", "環球晶", "STOCK", "TPEX", "TWD", 0, 2, new BigDecimal("410"), "TPEX");

        String json = """
                {
                  "msgArray": [
                    {
                      "c": "2330",
                      "ex": "tse",
                      "z": "1060.00",
                      "y": "1050.00",
                      "o": "1055.00",
                      "h": "1065.00",
                      "l": "1050.00",
                      "v": "12000",
                      "b": "1055.00_1050.00_1045.00_1040.00_1035.00_",
                      "g": "100_200_300_400_500_",
                      "a": "1060.00_1065.00_1070.00_1075.00_1080.00_",
                      "f": "50_60_70_80_90_"
                    },
                    {
                      "c": "6488",
                      "ex": "otc",
                      "z": "-",
                      "pz": "-",
                      "y": "410.00",
                      "o": "-",
                      "h": "-",
                      "l": "-",
                      "v": "0"
                    }
                  ]
                }
                """;

        var res = provider.parseResponse(json, Map.of("2330", tsmc, "6488", gw));
        assertThat(res.quotes()).containsKeys("2330.TW", "6488.TWO");

        var q2330 = res.quotes().get("2330.TW");
        assertThat(q2330.price()).isEqualTo(1060.0);
        assertThat(q2330.source()).isEqualTo("LIVE");
        assertThat(q2330.stale()).isFalse();
        assertThat(q2330.change()).isEqualTo(10.0);
        assertThat(q2330.volume()).isEqualTo(12_000_000L);
        assertThat(q2330.bid()).isEqualTo(1055.0);
        assertThat(q2330.ask()).isEqualTo(1060.0);

        var depth = provider.getCachedDepth("2330.TW");
        assertThat(depth).isPresent();
        assertThat(depth.get().bids()).hasSize(5);
        assertThat(depth.get().asks()).hasSize(5);
        assertThat(depth.get().bids().get(0).price()).isEqualTo(1055.0);
        assertThat(depth.get().bids().get(0).size()).isEqualTo(100);
        assertThat(depth.get().asks().get(0).price()).isEqualTo(1060.0);
        assertThat(depth.get().asks().get(0).size()).isEqualTo(50);

        var q6488 = res.quotes().get("6488.TWO");
        assertThat(q6488.price()).isEqualTo(410.0);
        assertThat(q6488.source()).isEqualTo("REF");
    }

    @Test
    void circuitBreakerOpensAfterFiveFailuresAndBacksOff() {
        MutableClock clock = new MutableClock(Instant.parse("2026-11-30T02:00:00Z"));
        TwseMisProvider provider = new TwseMisProvider(null, new ObjectMapper(), clock);

        for (int i = 0; i < 4; i++) {
            provider.recordFailure();
            assertThat(provider.isCircuitOpen()).isFalse();
        }
        provider.recordFailure(); // 5th failure -> open 60s
        assertThat(provider.isCircuitOpen()).isTrue();

        clock.advanceSeconds(59);
        assertThat(provider.isCircuitOpen()).isTrue();
        clock.advanceSeconds(2);
        assertThat(provider.isCircuitOpen()).isFalse();

        provider.recordFailure(); // 6th failure -> open 120s
        assertThat(provider.isCircuitOpen()).isTrue();
        clock.advanceSeconds(65);
        assertThat(provider.isCircuitOpen()).isTrue();

        provider.recordSuccess();
        assertThat(provider.isCircuitOpen()).isFalse();
        assertThat(provider.consecutiveFailures()).isZero();
    }
}
