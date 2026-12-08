package com.pulsetrade.web;

import com.pulsetrade.model.Models.Depth;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.provider.TwseMisProvider;
import com.pulsetrade.service.QuoteService;
import com.pulsetrade.service.StockService;
import com.pulsetrade.sim.DepthGenerator;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/stocks/{symbol}/depth")
public class DepthController {
    private final StockService stocks;
    private final QuoteService quotes;
    private final DepthGenerator generator;
    private final TwseMisProvider misProvider;

    public DepthController(StockService stocks, QuoteService quotes, DepthGenerator generator,
                           TwseMisProvider misProvider) {
        this.stocks = stocks;
        this.quotes = quotes;
        this.generator = generator;
        this.misProvider = misProvider;
    }

    @GetMapping
    public Depth depth(@PathVariable String symbol) {
        Stock stock = stocks.get(symbol);
        return misProvider.getCachedDepth(stock.symbol())
                .orElseGet(() -> generator.generate(quotes.get(stock.symbol()), stock.priceScale()));
    }
}
