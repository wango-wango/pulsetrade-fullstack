package com.pulsetrade.web;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.pulsetrade.auth.AuthPrincipal;
import com.pulsetrade.auth.JwtService;
import com.pulsetrade.model.Models.CreateTradeRequest;
import com.pulsetrade.model.Models.PortfolioSummary;
import com.pulsetrade.repo.UserRepository;
import com.pulsetrade.service.PortfolioHealthService;
import com.pulsetrade.service.PortfolioInsightsService;
import com.pulsetrade.service.PositionService;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class PortfolioControllerTest {
    private PositionService positionService;
    private PortfolioHealthService healthService;
    private PortfolioInsightsService insightsService;
    private JwtService jwtService;
    private UserRepository userRepository;
    private PortfolioController controller;

    @BeforeEach
    void setUp() {
        positionService = mock(PositionService.class);
        healthService = mock(PortfolioHealthService.class);
        insightsService = mock(PortfolioInsightsService.class);
        jwtService = mock(JwtService.class);
        userRepository = mock(UserRepository.class);
        controller = new PortfolioController(
                positionService, healthService, insightsService, jwtService, userRepository);
    }

    @Test
    void guestCannotAccessAnyPortfolioOrTradeEndpoint() {
        HttpServletRequest req = mock(HttpServletRequest.class);
        when(req.getHeader("Authorization")).thenReturn(null);
        when(jwtService.resolvePrincipal(null)).thenReturn(AuthPrincipal.guest());

        ApiException ex1 = assertThrows(ApiException.class, () -> controller.portfolio(req));
        ApiException ex2 = assertThrows(ApiException.class, () -> controller.listTrades(req));
        ApiException ex3 = assertThrows(ApiException.class, () -> controller.portfolioHealth(req));
        ApiException ex4 = assertThrows(ApiException.class, () -> controller.portfolioInsights(req));
        ApiException ex5 = assertThrows(ApiException.class, () -> controller.deleteTrade(1L, req));
        CreateTradeRequest body = new CreateTradeRequest("2330.TW", "BUY", 10, 1000.0, 0.0, 0.0, Instant.now(), null);
        ApiException ex6 = assertThrows(ApiException.class, () -> controller.createTrade(body, req));
        ApiException ex7 = assertThrows(ApiException.class, () -> controller.updateTrade(1L, body, req));

        for (ApiException ex : List.of(ex1, ex2, ex3, ex4, ex5, ex6, ex7)) {
            assertEquals(HttpStatus.UNAUTHORIZED, ex.status());
        }
        verifyNoInteractions(positionService, healthService, insightsService, userRepository);
    }

    @Test
    void authenticatedAdminScopesQueriesToResolvedUserId() {
        UUID adminId = UUID.fromString("11111111-1111-1111-1111-111111111111");
        HttpServletRequest req = mock(HttpServletRequest.class);
        when(req.getHeader("Authorization")).thenReturn("Bearer valid-token");
        when(jwtService.resolvePrincipal("Bearer valid-token"))
                .thenReturn(new AuthPrincipal("admin", AuthPrincipal.ROLE_ADMIN));
        when(userRepository.findOrCreateIdByUsername("admin")).thenReturn(adminId);

        PortfolioSummary expected = new PortfolioSummary(
                Instant.now(), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, List.of());
        when(positionService.getPortfolio(adminId, true)).thenReturn(expected);

        PortfolioSummary actual = controller.portfolio(req);
        assertEquals(expected, actual);
        verify(positionService).getPortfolio(adminId, true);

        controller.listTrades(req);
        verify(positionService).listTrades(adminId);

        controller.portfolioHealth(req);
        verify(healthService).analyze(adminId, true);

        controller.portfolioInsights(req);
        verify(insightsService).getInsights(adminId, true);

        CreateTradeRequest editBody = new CreateTradeRequest("2330.TW", "BUY", 20, 990.0, 0.0, 0.0, Instant.now(), "edit");
        controller.updateTrade(1L, editBody, req);
        verify(positionService).updateTrade(adminId, 1L, editBody);
    }
}
