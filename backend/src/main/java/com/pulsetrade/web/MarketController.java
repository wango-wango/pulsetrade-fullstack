package com.pulsetrade.web;

import com.pulsetrade.auth.AuthPrincipal;
import com.pulsetrade.auth.JwtService;
import com.pulsetrade.market.MarketSyncService;
import com.pulsetrade.model.Models.FeedStatus;
import com.pulsetrade.model.Models.FieldIssue;
import com.pulsetrade.model.Models.HeavyweightsResponse;
import com.pulsetrade.model.Models.MarketIndex;
import com.pulsetrade.model.Models.MarketNewsBriefingResponse;
import com.pulsetrade.model.Models.MarketsOverview;
import com.pulsetrade.model.Models.SectorFlowsResponse;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.service.MarketNewsService;
import com.pulsetrade.service.QuantMarketService;
import com.pulsetrade.service.StockService;
import com.pulsetrade.stream.MarketDataRouter;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/markets")
public class MarketController {
    private static final Set<String> TW_SYMS = Set.of(
            "^TWII", "^TWOII", "TXF-N", "^TWELEC", "^TWFIN", "TXF", "SGX-TWN", "SGX-TWN-N");
    private static final Set<String> US_SYMS = Set.of("SPX", "IXIC", "DJI", "SOX");
    private static final Set<String> INTL_SYMS = Set.of("N225", "HSI", "KS11", "GDAXI");

    private final Optional<MarketSyncService> marketSync;
    private final StockService stockService;
    private final MarketDataRouter router;
    private final JwtService jwtService;
    private final QuantMarketService quantMarketService;
    private final MarketNewsService marketNewsService;

    public MarketController(Optional<MarketSyncService> marketSync,
                            StockService stockService,
                            MarketDataRouter router,
                            JwtService jwtService,
                            QuantMarketService quantMarketService,
                            MarketNewsService marketNewsService) {
        this.marketSync = marketSync;
        this.stockService = stockService;
        this.router = router;
        this.jwtService = jwtService;
        this.quantMarketService = quantMarketService;
        this.marketNewsService = marketNewsService;
    }

    @GetMapping("/overview")
    public MarketsOverview overview() {
        return marketSync.map(MarketSyncService::getOverview).orElseGet(this::fallbackOverview);
    }

    @GetMapping("/heavyweights")
    public HeavyweightsResponse heavyweights(HttpServletRequest request) {
        AuthPrincipal principal = jwtService.resolvePrincipal(request.getHeader("Authorization"));
        return quantMarketService.heavyweights(principal.isAdmin());
    }

    @GetMapping("/sector-flows")
    public SectorFlowsResponse sectorFlows(HttpServletRequest request) {
        AuthPrincipal principal = jwtService.resolvePrincipal(request.getHeader("Authorization"));
        return quantMarketService.sectorFlows(principal.isAdmin());
    }

    @GetMapping("/news")
    public MarketNewsBriefingResponse news(
            @RequestParam(defaultValue = "ALL") String category,
            @RequestParam(defaultValue = "false") boolean refresh) {
        return marketNewsService.getBriefing(category, refresh);
    }

    @GetMapping("/feed-status")
    public FeedStatus feedStatus(HttpServletRequest request) {
        AuthPrincipal principal = jwtService.resolvePrincipal(request.getHeader("Authorization"));
        boolean isAdmin = principal.isAdmin();
        boolean fubonAlive = router.isFubonAlive();
        String activeSource = isAdmin
                ? (fubonAlive ? "FUBON_NEO" : "FALLBACK_PUBLIC")
                : "PUBLIC";
        return new FeedStatus(
                principal.role(),
                activeSource,
                fubonAlive,
                router.lastHeartbeat().orElse(null)
        );
    }

    @GetMapping("/{region}/indices")
    public List<MarketIndex> indices(@PathVariable String region) {
        String r = region == null ? "" : region.trim().toLowerCase(Locale.ROOT);
        MarketsOverview ov = overview();
        return switch (r) {
            case "tw" -> ov.tw();
            case "us" -> ov.us();
            case "intl" -> ov.intl();
            default -> throw ApiException.validation(List.of(
                    new FieldIssue("region", "must be one of tw, us, intl")));
        };
    }

    private MarketsOverview fallbackOverview() {
        Instant now = Instant.now();
        List<Stock> indexStocks = stockService.list().stream()
                .filter(s -> "INDEX".equalsIgnoreCase(s.market()) || "INDEX".equalsIgnoreCase(s.type()))
                .toList();
        return new MarketsOverview(
                now,
                toIndices(indexStocks, TW_SYMS, "tw", now),
                toIndices(indexStocks, US_SYMS, "us", now),
                toIndices(indexStocks, INTL_SYMS, "intl", now));
    }

    private static List<MarketIndex> toIndices(List<Stock> stocks, Set<String> allowed, String region, Instant now) {
        return stocks.stream()
                .filter(s -> allowed.contains(s.symbol()))
                .map(s -> {
                    double p = s.basePrice() != null ? s.basePrice().doubleValue() : 0.0;
                    return new MarketIndex(s.symbol(), s.name(), region, p, 0.0, 0.0, p, p, p, p, 0L, now, "DB", true);
                })
                .toList();
    }
}
