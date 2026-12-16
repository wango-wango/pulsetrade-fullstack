package com.pulsetrade.provider;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.model.Models.Stock;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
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

    private final Stock tsmc = new Stock("2330.TW", "台積電", "STOCK", "TWSE", "TWD", 0, 2, new BigDecimal("1050"), "TWSE");
    private final Stock gw = new Stock("6488.TWO", "環球晶", "STOCK", "TPEX", "TWD", 0, 2, new BigDecimal("410"), "TPEX");
    private final Stock aapl = new Stock("AAPL", "Apple Inc.", "STOCK", "NASDAQ", "USD", 0, 2, new BigDecimal("220"), "US");

    @Test
    void parsesNormalContractFixtureForTwseAndTpexWithFiveLevelDepth() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-16T02:00:00Z"));
        TwseMisProvider provider = new TwseMisProvider(null, new ObjectMapper(), clock);

        String json = readFixture("fixtures/twse-mis/mis-normal.json");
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

        var q6488 = res.quotes().get("6488.TWO");
        assertThat(q6488.price()).isEqualTo(418.5);
        assertThat(q6488.source()).isEqualTo("LIVE");
        assertThat(q6488.stale()).isFalse();
        assertThat(q6488.bid()).isEqualTo(418.0);
        assertThat(q6488.ask()).isEqualTo(418.5);

        var depth = provider.getCachedDepth("2330.TW");
        assertThat(depth).isPresent();
        assertThat(depth.get().bids()).hasSize(5);
        assertThat(depth.get().asks()).hasSize(5);
        assertThat(depth.get().bids().get(0).price()).isEqualTo(1055.0);
        assertThat(depth.get().bids().get(0).size()).isEqualTo(100);
        assertThat(depth.get().asks().get(0).price()).isEqualTo(1060.0);
        assertThat(depth.get().asks().get(0).size()).isEqualTo(50);
    }

    @Test
    void fallsBackToPzThenPrevCloseWithRefSourceWhenZIsDash() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-16T01:00:00Z"));
        TwseMisProvider provider = new TwseMisProvider(null, new ObjectMapper(), clock);

        String json = readFixture("fixtures/twse-mis/mis-z-dash.json");
        var res = provider.parseResponse(json, Map.of("2330", tsmc, "6488", gw));
        assertThat(res.quotes()).containsKeys("2330.TW", "6488.TWO");

        // z='-' with pz='1055.00' -> uses pz and marks source=REF
        var q2330 = res.quotes().get("2330.TW");
        assertThat(q2330.price()).isEqualTo(1055.0);
        assertThat(q2330.prevClose()).isEqualTo(1050.0);
        assertThat(q2330.source()).isEqualTo("REF");
        assertThat(q2330.stale()).isFalse();

        // z='-' and pz='-' -> falls back to y='410.00' and marks source=REF
        var q6488 = res.quotes().get("6488.TWO");
        assertThat(q6488.price()).isEqualTo(410.0);
        assertThat(q6488.prevClose()).isEqualTo(410.0);
        assertThat(q6488.source()).isEqualTo("REF");
        assertThat(q6488.stale()).isFalse();
    }

    @Test
    @SuppressWarnings("unchecked")
    void handlesEmptyResponseAndTimeoutWithoutThrowing() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-16T02:00:00Z"));
        HttpClient http = mock(HttpClient.class);
        TwseMisProvider provider = new TwseMisProvider(http, new ObjectMapper(), clock);

        // 1. Empty msgArray fixture
        String emptyJson = readFixture("fixtures/twse-mis/mis-empty.json");
        var emptyRes = provider.parseResponse(emptyJson, Map.of("2330", tsmc));
        assertThat(emptyRes.quotes()).isEmpty();
        assertThat(emptyRes.depths()).isEmpty();

        // 2. Blank / malformed body never throws
        assertThat(provider.parseResponse("", Map.of()).quotes()).isEmpty();
        assertThat(provider.parseResponse("not-json", Map.of()).quotes()).isEmpty();

        // 3. HttpTimeoutException during fetchBatch never throws and records failure
        HttpResponse<Object> warmupOk = mock(HttpResponse.class);
        when(warmupOk.statusCode()).thenReturn(200);
        when(http.send(any(HttpRequest.class), any()))
                .thenReturn(warmupOk)
                .thenThrow(new HttpTimeoutException("MIS read timed out"));

        var timeoutRes = provider.fetchBatch(List.of(tsmc, gw));
        assertThat(timeoutRes.quotes()).isEmpty();
        assertThat(provider.consecutiveFailures()).isEqualTo(1);
    }

    @Test
    void routesTwseAndTpexByStocksMarketAndIgnoresUsStocks() {
        assertThat(TwseMisProvider.toExCh(tsmc)).isEqualTo("tse_2330.tw");
        assertThat(TwseMisProvider.toExCh(gw)).isEqualTo("otc_6488.tw");
        assertThat(TwseMisProvider.toExCh(aapl)).isNull();

        Stock twii = new Stock("^TWII", "加權指數", "INDEX", "TWSE", "TWD", 0, 2, new BigDecimal("22000"), "INDEX");
        Stock twoii = new Stock("^TWOII", "櫃買指數", "INDEX", "TPEX", "TWD", 0, 2, new BigDecimal("250"), "INDEX");
        assertThat(TwseMisProvider.toExCh(twii)).isEqualTo("tse_t00.tw");
        assertThat(TwseMisProvider.toExCh(twoii)).isEqualTo("otc_o00.tw");
    }

    @Test
    void circuitBreakerOpensAfterFiveFailuresAndBacksOff() {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-16T02:00:00Z"));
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

    private static String readFixture(String path) throws IOException {
        try (InputStream in = TwseMisProviderTest.class.getClassLoader().getResourceAsStream(path)) {
            assertThat(in).as("fixture %s should exist", path).isNotNull();
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
