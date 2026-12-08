package com.pulsetrade.sim;

import com.pulsetrade.model.Models.Depth;
import com.pulsetrade.model.Models.DepthLevel;
import com.pulsetrade.model.Models.Quote;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.stereotype.Component;

/** Builds a mock 10-level order book around the quote's bid/ask. */
@Component
public class DepthGenerator {
    public static final int LEVELS = 10;

    public Depth generate(Quote q, int scale) {
        ThreadLocalRandom rnd = ThreadLocalRandom.current();
        double tick = Math.pow(10, -scale);
        double step = tick * Math.max(1, Math.round(q.price() * 0.0001 / tick));
        List<DepthLevel> bids = new ArrayList<>(LEVELS);
        List<DepthLevel> asks = new ArrayList<>(LEVELS);
        for (int i = 0; i < LEVELS; i++) {
            int bidSize = i == 0 ? q.bidSize() : 100 * (1 + rnd.nextInt(10));
            int askSize = i == 0 ? q.askSize() : 100 * (1 + rnd.nextInt(10));
            bids.add(new DepthLevel(Gbm.round(q.bid() - i * step, scale), bidSize));
            asks.add(new DepthLevel(Gbm.round(q.ask() + i * step, scale), askSize));
        }
        return new Depth(q.symbol(), q.timestamp(), bids, asks);
    }
}
