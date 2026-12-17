package com.pulsetrade.market;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TwelveDataProvider;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.provider.TwseMisProvider.MisBatchResult;
import com.pulsetrade.repo.CandleRepository;
import com.pulsetrade.stream.RedisQuotePublisher;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

class QuoteFallbackChainTest {
    private QuoteCache quoteCache;
    private MarketClock clock;
    private TwseMisProvider misProvider;
    private TwelveDataProvider twelveData;
    private CandleRepository candleRepo;
    private RedisQuotePublisher publisher;
    private QuoteFallbackChain chain;
    private ListAppender<ILoggingEvent> logAppender;
    private Logger chainLogger;

    private final Stock tsmc = new Stock("2330.TW", "台積電", "STOCK", "TWSE", "TWD", 0, 2,
            new BigDecimal("1050.00"), "TWSE");

    @BeforeEach
    void setUp() {
        quoteCache = mock(QuoteCache.class);
        clock = mock(MarketClock.class);
        misProvider = mock(TwseMisProvider.class);
        twelveData = mock(TwelveDataProvider.class);
        candleRepo = mock(CandleRepository.class);
        publisher = mock(RedisQuotePublisher.class);
        chain = new QuoteFallbackChain(quoteCache, clock, misProvider, twelveData, candleRepo, publisher);

        chainLogger = (Logger) LoggerFactory.getLogger(QuoteFallbackChain.class);
        logAppender = new ListAppender<>();
        logAppender.start();
        chainLogger.addAppender(logAppender);
    }

    @AfterEach
    void tearDown() {
        chainLogger.detachAppender(logAppender);
    }

    @Test
    void returnsCachedCloseSnapshotDuringOffHoursWithoutFallbackWarning() {
        when(clock.isTwTradingHours()).thenReturn(false);
        Quote closeQ = new Quote("2330.TW", 0, Instant.now(), 1050, 1050, 1050, 0, 0, 0,
                1045, 1055, 1040, 1045, 5, 0.48, 20000, 0, "TWD", "CLOSE", false);
        when(quoteCache.get("2330.TW")).thenReturn(Optional.of(closeQ));

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("CLOSE");
        assertThat(res.get().stale()).isFalse();
        assertThat(warnLogs()).isEmpty();
    }

    @Test
    void returnsLiveMisQuoteAndPublishesToCacheDuringTradingHours() {
        when(clock.isTwTradingHours()).thenReturn(true);
        when(quoteCache.get("2330.TW")).thenReturn(Optional.empty());
        Quote liveQ = new Quote("2330.TW", 2, Instant.now(), 1060, 1055, 1060, 5, 10, 20,
                1055, 1065, 1050, 1050, 10, 0.95, 12000, 0, "TWD", "LIVE", false);
        when(misProvider.fetchBatch(any())).thenReturn(new MisBatchResult(Map.of("2330.TW", liveQ), Map.of()));

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("LIVE");
        assertThat(res.get().stale()).isFalse();
        verify(publisher).publish(liveQ);
        assertThat(warnLogs()).isEmpty();
    }

    @Test
    void fallsBackToStaleCacheAndLogsWarningWhenMisFailsDuringTradingHours() {
        when(clock.isTwTradingHours()).thenReturn(true);
        Quote oldCached = new Quote("2330.TW", 1, Instant.now().minusSeconds(120), 1048, 1048, 1048, 0, 0, 0,
                1045, 1050, 1040, 1045, 3, 0.29, 10000, 0, "TWD", "CLOSE", false);
        when(quoteCache.get("2330.TW")).thenReturn(Optional.of(oldCached));
        when(quoteCache.isFreshLive(oldCached)).thenReturn(false);
        when(misProvider.fetchBatch(any())).thenReturn(new MisBatchResult(Map.of(), Map.of()));

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("CACHE");
        assertThat(res.get().stale()).isTrue();
        assertThat(res.get().price()).isEqualTo(1048.0);
        assertThat(warnLogs()).anyMatch(m -> m.contains("Quote fallback [2330.TW]") && m.contains("stale CACHE"));
    }

    @Test
    void fallsBackToDbCandleAndLogsWarningWhenRedisAndMisEmpty() {
        when(clock.isTwTradingHours()).thenReturn(true);
        when(quoteCache.get("2330.TW")).thenReturn(Optional.empty());
        when(misProvider.fetchBatch(any())).thenReturn(new MisBatchResult(Map.of(), Map.of()));
        Instant ts = Instant.parse("2026-12-15T00:00:00Z");
        when(candleRepo.findBefore(eq("2330.TW"), eq(Interval.D1), any(), anyInt()))
                .thenReturn(List.of(new Candle(ts.getEpochSecond(), ts, 1040, 1060, 1035, 1055, 30000)));

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("DB");
        assertThat(res.get().stale()).isTrue();
        assertThat(res.get().price()).isEqualTo(1055.0);
        assertThat(warnLogs()).anyMatch(m -> m.contains("Quote fallback [2330.TW]") && m.contains("DB daily candle"));
    }

    @Test
    void fallsBackToBasePriceAndLogsWarningWhenNoOtherSourceAvailable() {
        when(clock.isTwTradingHours()).thenReturn(false);
        when(quoteCache.get("2330.TW")).thenReturn(Optional.empty());
        when(candleRepo.findBefore(eq("2330.TW"), eq(Interval.D1), any(), anyInt())).thenReturn(List.of());

        Optional<Quote> res = chain.resolve(tsmc);
        assertThat(res).isPresent();
        assertThat(res.get().source()).isEqualTo("DB");
        assertThat(res.get().stale()).isTrue();
        assertThat(res.get().price()).isEqualTo(1050.0);
        assertThat(warnLogs()).anyMatch(m -> m.contains("Quote fallback [2330.TW]") && m.contains("basePrice"));
    }

    private List<String> warnLogs() {
        return logAppender.list.stream()
                .filter(e -> e.getLevel().isGreaterOrEqual(Level.WARN))
                .map(ILoggingEvent::getFormattedMessage)
                .toList();
    }
}
