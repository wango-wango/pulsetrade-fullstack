package com.pulsetrade.auth;

import com.pulsetrade.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    public record LoginRequest(@NotBlank String username, @NotBlank String password) {}

    public record LoginResponse(String token, String username, String role, Instant expiresAt) {}

    public record MeResponse(String username, String role) {}

    private final JwtService jwtService;
    private final String adminUsername;
    private final String adminPassword;

    public AuthController(
            JwtService jwtService,
            @Value("${pulsetrade.auth.admin-username:admin}") String adminUsername,
            @Value("${pulsetrade.auth.admin-password:pulsetrade-admin}") String adminPassword) {
        this.jwtService = jwtService;
        this.adminUsername = adminUsername;
        this.adminPassword = adminPassword;
    }

    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        boolean userMatch = constantTimeEquals(adminUsername, request.username());
        boolean passMatch = constantTimeEquals(adminPassword, request.password());
        if (!userMatch || !passMatch) {
            throw ApiException.invalidCredentials();
        }
        String token = jwtService.issueAdminToken(adminUsername);
        Instant expiresAt = jwtService.computeExpiry();
        return new LoginResponse(token, adminUsername, AuthPrincipal.ROLE_ADMIN, expiresAt);
    }

    @GetMapping("/me")
    public MeResponse me(@RequestHeader(value = "Authorization", required = false) String authorization) {
        AuthPrincipal principal = jwtService.resolvePrincipal(authorization);
        return new MeResponse(principal.username(), principal.role());
    }

    private static boolean constantTimeEquals(String expected, String actual) {
        if (expected == null || actual == null) {
            return false;
        }
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                actual.getBytes(StandardCharsets.UTF_8));
    }
}
