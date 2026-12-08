package com.pulsetrade.web;

import com.pulsetrade.model.Models.DailyReport;
import com.pulsetrade.service.ReportService;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/reports")
public class ReportController {
    private final ReportService reports;

    public ReportController(ReportService reports) {
        this.reports = reports;
    }

    @GetMapping
    public List<DailyReport> list(
            @RequestParam(required = false) String market,
            @RequestParam(defaultValue = "30") int limit) {
        return reports.list(market, limit);
    }

    @GetMapping("/latest")
    public DailyReport latest(@RequestParam(defaultValue = "TW") String market) {
        return reports.latest(market);
    }

    @PostMapping("/generate")
    public DailyReport generate(@RequestParam(defaultValue = "TW") String market) {
        return reports.generate(market);
    }
}
