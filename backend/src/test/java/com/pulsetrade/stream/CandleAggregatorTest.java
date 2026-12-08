package com.pulsetrade.stream;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.CandleUpdate;
import com.pulsetrade.repo.CandleRepository;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.simp.SimpMessagingTemplate;

class CandleAggregatorTest {
    private final CandleRepository repo = mock(CandleRepository.class);
    private final SimpMessagingTemplate template = mock(SimpMessagingTemplate.class);
    private final CandleAggregator agg = new CandleAggregator(repo, template);

    @Test
    void ticksInSameBucketMergeIntoOneCandle() {
        Instant t0 = Instant.parse("2026-01-05T14:00:10Z");
        agg.apply("AAPL", t0, 100, 10);
        agg.apply("AAPL", t0.plusSeconds(60), 103, 20);
        agg.apply("AAPL", t0.plusSeconds(120), 99, 5);

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(template, times(3)).convertAndSend(eq("/topic/candles/AAPL/15m"), payload.capture());
        CandleUpdate last = (CandleUpdate) payload.getValue();
        org.assertj.core.api.Assertions.assertThat(last.open()).isEqualTo(100);
        org.assertj.core.api.Assertions.assertThat(last.high()).isEqualTo(103);
        org.assertj.core.api.Assertions.assertThat(last.low()).isEqualTo(99);
        org.assertj.core.api.Assertions.assertThat(last.close()).isEqualTo(99);
        org.assertj.core.api.Assertions.assertThat(last.volume()).isEqualTo(35);
        org.assertj.core.api.Assertions.assertThat(last.isClosed()).isFalse();
        org.assertj.core.api.Assertions.assertThat(last.time()).isEqualTo(Instant.parse("2026-01-05T14:00:00Z").getEpochSecond());
    }

    @Test
    void rolloverEmitsClosedCandleAndPersistsIt() {
        Instant t0 = Instant.parse("2026-01-05T14:00:10Z");
        agg.apply("AAPL", t0, 100, 10);
        agg.apply("AAPL", Instant.parse("2026-01-05T14:15:01Z"), 105, 7);

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(template, times(3)).convertAndSend(eq("/topic/candles/AAPL/15m"), payload.capture());
        var updates = payload.getAllValues().stream().map(CandleUpdate.class::cast).toList();
        org.assertj.core.api.Assertions.assertThat(updates.get(1).isClosed()).isTrue();
        org.assertj.core.api.Assertions.assertThat(updates.get(1).close()).isEqualTo(100);
        org.assertj.core.api.Assertions.assertThat(updates.get(2).isClosed()).isFalse();
        org.assertj.core.api.Assertions.assertThat(updates.get(2).open()).isEqualTo(105);

        ArgumentCaptor<Candle> saved = ArgumentCaptor.forClass(Candle.class);
        verify(repo, times(1)).upsert(eq("AAPL"), eq(Interval.M15), saved.capture());
        org.assertj.core.api.Assertions.assertThat(saved.getValue().timestamp())
                .isEqualTo(Instant.parse("2026-01-05T14:00:00Z"));
        verify(repo, times(0)).upsert(eq("AAPL"), eq(Interval.H1), any());
    }
}
