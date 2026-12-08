package com.pulsetrade.web;

import com.pulsetrade.model.Models.FundamentalsResponse;
import com.pulsetrade.model.Models.InstitutionalResponse;
import com.pulsetrade.service.AnalyticsService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/stocks/{symbol}")
public class AnalyticsController {
    private final AnalyticsService analytics;

    public AnalyticsController(AnalyticsService analytics) {
        this.analytics = analytics;
    }

    @GetMapping("/institutional")
    public InstitutionalResponse institutional(@PathVariable String symbol,
                                               @RequestParam(defaultValue = "120") int days) {
        return analytics.institutional(symbol, days);
    }

    @GetMapping("/fundamentals")
    public FundamentalsResponse fundamentals(@PathVariable String symbol) {
        return analytics.fundamentals(symbol);
    }
}
