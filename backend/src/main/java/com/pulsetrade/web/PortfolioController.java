package com.pulsetrade.web;

import com.pulsetrade.auth.AuthPrincipal;
import com.pulsetrade.auth.JwtService;
import com.pulsetrade.market.MarketSyncService;
import com.pulsetrade.model.Models.CreateTradeRequest;
import com.pulsetrade.model.Models.PortfolioHealthResponse;
import com.pulsetrade.model.Models.PortfolioInsightsResponse;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.model.Models.TradeRecord;
import com.pulsetrade.repo.TradeRepository;
import com.pulsetrade.repo.UserRepository;
import com.pulsetrade.service.PortfolioHealthService;
import com.pulsetrade.service.PortfolioInsightsService;
import com.pulsetrade.service.PositionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Private portfolio &amp; trade endpoints strictly bound to the authenticated account.
 * Unauthenticated guests always receive HTTP 401 Unauthorized.
 */
@RestController
@RequestMapping("/api/v1")
public class PortfolioController {
    private final PositionService positions;
    private final PortfolioHealthService healthService;
    private final PortfolioInsightsService insightsService;
    private final JwtService jwtService;
    private final UserRepository userRepository;
    private final MarketSyncService marketSync;
    private final TradeRepository tradeRepository;

    @Autowired
    public PortfolioController(PositionService positions,
                               PortfolioHealthService healthService,
                               PortfolioInsightsService insightsService,
                               JwtService jwtService,
                               UserRepository userRepository,
                               ObjectProvider<MarketSyncService> marketSyncProvider,
                               ObjectProvider<TradeRepository> tradeRepositoryProvider) {
        this(positions, healthService, insightsService, jwtService, userRepository,
                marketSyncProvider != null ? marketSyncProvider.getIfAvailable() : null,
                tradeRepositoryProvider != null ? tradeRepositoryProvider.getIfAvailable() : null);
    }

    public PortfolioController(PositionService positions,
                               PortfolioHealthService healthService,
                               PortfolioInsightsService insightsService,
                               JwtService jwtService,
                               UserRepository userRepository) {
        this(positions, healthService, insightsService, jwtService, userRepository,
                (MarketSyncService) null, (TradeRepository) null);
    }

    private PortfolioController(PositionService positions,
                                PortfolioHealthService healthService,
                                PortfolioInsightsService insightsService,
                                JwtService jwtService,
                                UserRepository userRepository,
                                MarketSyncService marketSync,
                                TradeRepository tradeRepository) {
        this.positions = positions;
        this.healthService = healthService;
        this.insightsService = insightsService;
        this.jwtService = jwtService;
        this.userRepository = userRepository;
        this.marketSync = marketSync;
        this.tradeRepository = tradeRepository;
    }

    @GetMapping("/trades")
    public List<TradeRecord> listTrades(HttpServletRequest request) {
        UUID userId = requireAuthenticatedUserId(request);
        return positions.listTrades(userId);
    }

    @PostMapping("/trades")
    @ResponseStatus(HttpStatus.CREATED)
    public TradeRecord createTrade(@Valid @RequestBody CreateTradeRequest body, HttpServletRequest request) {
        UUID userId = requireAuthenticatedUserId(request);
        return positions.createTrade(userId, body);
    }

    @PutMapping("/trades/{id}")
    public TradeRecord updateTrade(@PathVariable long id,
                                   @Valid @RequestBody CreateTradeRequest body,
                                   HttpServletRequest request) {
        UUID userId = requireAuthenticatedUserId(request);
        return positions.updateTrade(userId, id, body);
    }

    @DeleteMapping("/trades/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteTrade(@PathVariable long id, HttpServletRequest request) {
        UUID userId = requireAuthenticatedUserId(request);
        positions.deleteTrade(userId, id);
    }

    @GetMapping("/portfolio")
    public PortfolioSummary portfolio(
            @RequestParam(defaultValue = "false") boolean refresh,
            HttpServletRequest request) {
        UUID userId = requireAuthenticatedUserId(request);
        if (refresh && marketSync != null) {
            List<String> held = tradeRepository != null
                    ? tradeRepository.findDistinctSymbolsByUser(userId)
                    : List.of();
            marketSync.refreshLatestTwQuotes(held);
        }
        return positions.getPortfolio(userId, true);
    }

    public PortfolioSummary portfolio(HttpServletRequest request) {
        return portfolio(false, request);
    }

    @GetMapping("/portfolio/health")
    public PortfolioHealthResponse portfolioHealth(HttpServletRequest request) {
        UUID userId = requireAuthenticatedUserId(request);
        return healthService.analyze(userId, true);
    }

    @GetMapping("/portfolio/insights")
    public PortfolioInsightsResponse portfolioInsights(HttpServletRequest request) {
        UUID userId = requireAuthenticatedUserId(request);
        return insightsService.getInsights(userId, true);
    }

    private UUID requireAuthenticatedUserId(HttpServletRequest request) {
        AuthPrincipal principal = jwtService.resolvePrincipal(request.getHeader("Authorization"));
        if (!principal.isAdmin()) {
            throw ApiException.unauthorized("請先登入帳號後再檢視或管理個人庫存。");
        }
        return userRepository.findOrCreateIdByUsername(principal.username());
    }
}
