package com.pulsetrade.auth;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/** Lightweight HMAC-SHA256 JWT issuer and verifier with zero external crypto dependencies. */
@Service
public class JwtService {
    private static final String HMAC_ALG = "HmacSHA256";
    private static final String HEADER_JSON = "{\"alg\":\"HS256\",\"typ\":\"JWT\"}";
    private static final Base64.Encoder URL_ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder URL_DECODER = Base64.getUrlDecoder();

    private final byte[] secretBytes;
    private final long ttlSeconds;
    private final ObjectMapper mapper;
    private final Clock clock;

    @Autowired
    public JwtService(
            @Value("${pulsetrade.auth.jwt-secret:pulsetrade-dev-jwt-secret-change-in-prod-32bytes}") String secret,
            @Value("${pulsetrade.auth.jwt-ttl-hours:24}") long ttlHours,
            ObjectMapper mapper) {
        this(secret, ttlHours * 3600L, mapper, Clock.systemUTC());
    }

    JwtService(String secret, long ttlSeconds, ObjectMapper mapper, Clock clock) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalArgumentException("JWT secret must not be blank");
        }
        this.secretBytes = secret.getBytes(StandardCharsets.UTF_8);
        this.ttlSeconds = Math.max(1L, ttlSeconds);
        this.mapper = mapper;
        this.clock = clock;
    }

    public long ttlSeconds() {
        return ttlSeconds;
    }

    public Instant computeExpiry() {
        return clock.instant().plusSeconds(ttlSeconds);
    }

    public String issueAdminToken(String username) {
        long nowSec = clock.instant().getEpochSecond();
        long expSec = nowSec + ttlSeconds;
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("sub", username);
        payload.put("role", AuthPrincipal.ROLE_ADMIN);
        payload.put("iat", nowSec);
        payload.put("exp", expSec);

        try {
            String headerB64 = URL_ENCODER.encodeToString(HEADER_JSON.getBytes(StandardCharsets.UTF_8));
            String payloadB64 = URL_ENCODER.encodeToString(mapper.writeValueAsBytes(payload));
            String signingInput = headerB64 + "." + payloadB64;
            String sigB64 = URL_ENCODER.encodeToString(hmacSha256(signingInput));
            return signingInput + "." + sigB64;
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Failed to serialize JWT payload", e);
        }
    }

    public Optional<AuthPrincipal> verify(String token) {
        if (token == null || token.isBlank()) {
            return Optional.empty();
        }
        String[] parts = token.trim().split("\\.");
        if (parts.length != 3) {
            return Optional.empty();
        }
        try {
            byte[] headerBytes = URL_DECODER.decode(parts[0]);
            JsonNode header = mapper.readTree(headerBytes);
            if (!"HS256".equals(header.path("alg").asText())) {
                return Optional.empty();
            }

            byte[] providedSig = URL_DECODER.decode(parts[2]);
            byte[] expectedSig = hmacSha256(parts[0] + "." + parts[1]);
            if (!MessageDigest.isEqual(expectedSig, providedSig)) {
                return Optional.empty();
            }

            byte[] payloadBytes = URL_DECODER.decode(parts[1]);
            JsonNode payload = mapper.readTree(payloadBytes);
            long exp = payload.path("exp").asLong(0L);
            if (exp <= clock.instant().getEpochSecond()) {
                return Optional.empty();
            }
            String sub = payload.path("sub").asText("");
            String role = payload.path("role").asText("");
            if (sub.isBlank() || role.isBlank()) {
                return Optional.empty();
            }
            return Optional.of(new AuthPrincipal(sub, role));
        } catch (IllegalArgumentException | java.io.IOException e) {
            return Optional.empty();
        }
    }

    /** Extracts a Bearer token from an Authorization header and verifies it, defaulting to ROLE_GUEST. */
    public AuthPrincipal resolvePrincipal(String authorizationHeader) {
        if (authorizationHeader == null || authorizationHeader.isBlank()) {
            return AuthPrincipal.guest();
        }
        String trimmed = authorizationHeader.trim();
        if (trimmed.regionMatches(true, 0, "Bearer ", 0, 7)) {
            String token = trimmed.substring(7).trim();
            return verify(token).orElseGet(AuthPrincipal::guest);
        }
        return AuthPrincipal.guest();
    }

    private byte[] hmacSha256(String data) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALG);
            mac.init(new SecretKeySpec(secretBytes, HMAC_ALG));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 unavailable", e);
        }
    }
}
