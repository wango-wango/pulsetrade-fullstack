package com.pulsetrade.web;

import com.pulsetrade.model.Interval;
import com.pulsetrade.model.Models.CandleResponse;
import com.pulsetrade.model.Models.FieldIssue;
import com.pulsetrade.service.CandleService;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/stocks/{symbol}/candles")
public class CandleController {
    private final CandleService candles;

    public CandleController(CandleService candles) {
        this.candles = candles;
    }

    @GetMapping
    public CandleResponse candles(@PathVariable String symbol,
                                  @RequestParam(required = false) String interval,
                                  @RequestParam(required = false) Integer limit,
                                  @RequestParam(required = false) Instant to) {
        List<FieldIssue> errors = new ArrayList<>();
        String sym = Symbols.normalize(symbol);
        if (!Symbols.isValid(sym)) {
            errors.add(new FieldIssue("symbol", "must match " + Symbols.pattern()));
        }
        Interval iv = Interval.D1;
        if (interval != null) {
            var parsed = Interval.fromCode(interval);
            if (parsed.isPresent()) {
                iv = parsed.get();
            } else {
                errors.add(new FieldIssue("interval", "must be one of 15m, 1H, 1D"));
            }
        }
        int lim = limit == null ? 100 : limit;
        if (lim < 1 || lim > 1000) {
            errors.add(new FieldIssue("limit", "must be between 1 and 1000"));
        }
        if (!errors.isEmpty()) {
            throw ApiException.validation(errors);
        }
        return candles.candles(sym, iv, lim, to);
    }
}
