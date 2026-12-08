package com.pulsetrade.web;

import com.pulsetrade.auth.JwtService;
import com.pulsetrade.model.Models.Quote;
import com.pulsetrade.model.Models.QuoteList;
import com.pulsetrade.service.QuoteService;
import com.pulsetrade.stream.MarketDataRouter;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/quotes")
public class QuoteController {
    private final QuoteService quotes;
    private final MarketDataRouter router;
    private final JwtService jwtService;

    public QuoteController(QuoteService quotes, MarketDataRouter router, JwtService jwtService) {
        this.quotes = quotes;
        this.router = router;
        this.jwtService = jwtService;
    }

    @GetMapping
    public QuoteList all() {
        return quotes.all();
    }

    @GetMapping("/{symbol}")
    public Quote get(@PathVariable String symbol, HttpServletRequest request) {
        boolean isAdmin = jwtService.resolvePrincipal(request.getHeader("Authorization")).isAdmin();
        return router.resolveQuote(symbol, isAdmin);
    }
}
