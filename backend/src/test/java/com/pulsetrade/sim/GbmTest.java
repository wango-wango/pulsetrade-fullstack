package com.pulsetrade.sim;

import static org.assertj.core.api.Assertions.assertThat;

import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.Stock;
import java.math.BigDecimal;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class GbmTest {
    @Test
    void zeroShockAppliesOnlyItoCorrection() {
        double next = Gbm.step(100, 0, 0.01, 0);
        assertThat(next).isCloseTo(100 * Math.exp(-0.5 * 0.01 * 0.01), org.assertj.core.data.Offset.offset(1e-9));
    }

    @Test
    void positiveShockRaisesPriceAndPriceStaysPositive() {
        assertThat(Gbm.step(100, 0, 0.01, 1)).isGreaterThan(100);
        assertThat(Gbm.step(100, 0, 0.01, -50)).isPositive();
    }

    @Test
    void simulatorQuotesAreConsistent() {
        QuoteSimulator sim = new QuoteSimulator(null, null, null);
        Stock s = new Stock("AAPL", "Apple Inc.", "STOCK", "NASDAQ", "USD", 15_300_000_000L, 2, new BigDecimal("225.00"));
        long lastSeq = 0;
        long lastVol = 0;
        for (int i = 0; i < 500; i++) {
            Quote q = sim.next(s, Instant.now());
            assertThat(q.ask()).isGreaterThan(q.bid());
            assertThat(q.high()).isGreaterThanOrEqualTo(q.price());
            assertThat(q.low()).isLessThanOrEqualTo(q.price());
            assertThat(q.seq()).isGreaterThan(lastSeq);
            assertThat(q.volume()).isGreaterThanOrEqualTo(lastVol);
            assertThat(q.price()).isPositive();
            lastSeq = q.seq();
            lastVol = q.volume();
        }
    }

    @Test
    void seededCandlesAreValidAndAnchoredToBasePrice() {
        Stock s = new Stock("2330.TW", "TSMC", "STOCK", "TWSE", "TWD", 25_930_000_000L, 0, new BigDecimal("1050.00"));
        var bars = CandleSeeder.generate(s, com.pulsetrade.model.Interval.M15, 300, Instant.now(), new java.util.Random(1));
        assertThat(bars).hasSize(300);
        assertThat(bars.get(299).close()).isEqualTo(1050.0);
        for (var c : bars) {
            assertThat(c.high()).isGreaterThanOrEqualTo(Math.max(c.open(), c.close()));
            assertThat(c.low()).isLessThanOrEqualTo(Math.min(c.open(), c.close()));
        }
        assertThat(bars.get(0).time()).isLessThan(bars.get(1).time());
    }
}
