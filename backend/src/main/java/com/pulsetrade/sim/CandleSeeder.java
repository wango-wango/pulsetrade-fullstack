package com.pulsetrade.sim;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.Candle;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.repo.CandleRepository;
import com.pulsetrade.service.StockService;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Seeds historical candles on startup. Idempotent: a symbol/interval that already has rows is skipped and
 * inserts use ON CONFLICT DO NOTHING. Bars end at the last completed bucket and the series is anchored so the
 * final close equals the stock's base price.
 */
@Component
@ConditionalOnProperty(name = "pulsetrade.mode", havingValue = "simulator")
public class CandleSeeder implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(CandleSeeder.class);

    private final StockService stocks;
    private final CandleRepository repo;

    public CandleSeeder(StockService stocks, CandleRepository repo) {
        this.stocks = stocks;
        this.repo = repo;
    }

    @Override
    public void run(ApplicationArguments args) {
        Instant now = Instant.now();
        for (Stock stock : stocks.list()) {
            for (Interval iv : Interval.values()) {
                if (repo.count(stock.symbol(), iv) > 0) {
                    continue;
                }
                List<Candle> bars = generate(stock, iv, barCount(iv), now, new Random(stock.symbol().hashCode() * 31L + iv.ordinal()));
                repo.insertBatchIgnoreConflicts(stock.symbol(), iv, bars);
                log.info("Seeded {} {} candles for {}", bars.size(), iv.code(), stock.symbol());
            }
        }
    }

    static int barCount(Interval iv) {
        return switch (iv) {
            case D1 -> 500;
            case H1 -> 1000;
            case M15 -> 2000;
        };
    }

    /** Intraday slots: weekdays 13:00-19:59 UTC; daily bars: weekdays. */
    static boolean isTradingSlot(Instant t, Interval iv) {
        var z = t.atZone(ZoneOffset.UTC);
        DayOfWeek d = z.getDayOfWeek();
        if (d == DayOfWeek.SATURDAY || d == DayOfWeek.SUNDAY) {
            return false;
        }
        return iv == Interval.D1 || (z.getHour() >= 13 && z.getHour() < 20);
    }

    /** Generates {@code bars} ascending candles ending before the bucket containing {@code now}. */
    public static List<Candle> generate(Stock stock, Interval iv, int bars, Instant now, Random rnd) {
        List<Instant> slots = new ArrayList<>(bars);
        long cursor = iv.bucketStart(now) - iv.seconds();
        while (slots.size() < bars) {
            Instant t = Instant.ofEpochSecond(cursor);
            if (isTradingSlot(t, iv)) {
                slots.add(t);
            }
            cursor -= iv.seconds();
        }
        Collections.reverse(slots);

        double vol = switch (iv) {
            case M15 -> 0.0015;
            case H1 -> 0.003;
            case D1 -> 0.012;
        };
        if ("ETF".equals(stock.type())) {
            vol *= 0.6;
        }
        double dailyVolume = stock.sharesOutstanding() / 400.0;
        double barVolume = switch (iv) {
            case D1 -> dailyVolume;
            case H1 -> dailyVolume / 7;
            case M15 -> dailyVolume / 28;
        };

        int n = slots.size();
        double[] o = new double[n];
        double[] h = new double[n];
        double[] l = new double[n];
        double[] c = new double[n];
        double p = 1.0;
        for (int i = 0; i < n; i++) {
            o[i] = p;
            c[i] = Gbm.step(p, 0, vol, rnd.nextGaussian());
            h[i] = Math.max(o[i], c[i]) * (1 + Math.abs(rnd.nextGaussian()) * vol * 0.4);
            l[i] = Math.min(o[i], c[i]) * (1 - Math.abs(rnd.nextGaussian()) * vol * 0.4);
            p = c[i];
        }
        double k = stock.basePrice().doubleValue() / c[n - 1];
        int scale = stock.priceScale();
        double min = Math.pow(10, -scale);

        List<Candle> out = new ArrayList<>(n);
        for (int i = 0; i < n; i++) {
            double ro = Math.max(min, Gbm.round(o[i] * k, scale));
            double rc = Math.max(min, Gbm.round(c[i] * k, scale));
            double rh = Math.max(Gbm.round(h[i] * k, scale), Math.max(ro, rc));
            double rl = Math.min(Math.max(min, Gbm.round(l[i] * k, scale)), Math.min(ro, rc));
            long volume = Math.max(1, Math.round(barVolume * (0.6 + 0.8 * rnd.nextDouble())));
            Instant ts = slots.get(i);
            out.add(new Candle(ts.getEpochSecond(), ts, ro, rh, rl, rc, volume));
        }
        return out;
    }
}
