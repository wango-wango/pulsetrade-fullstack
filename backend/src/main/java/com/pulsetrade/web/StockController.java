package com.pulsetrade.web;

import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.service.StockService;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/stocks")
public class StockController {
    private final StockService stocks;

    public StockController(StockService stocks) {
        this.stocks = stocks;
    }

    @GetMapping
    public List<Stock> list(@RequestParam(required = false) String q,
                            @RequestParam(required = false) String market,
                            @RequestParam(defaultValue = "100") int limit) {
        return stocks.search(q, market, limit);
    }

    @GetMapping("/{symbol}")
    public Stock get(@PathVariable String symbol) {
        return stocks.get(symbol);
    }
}
