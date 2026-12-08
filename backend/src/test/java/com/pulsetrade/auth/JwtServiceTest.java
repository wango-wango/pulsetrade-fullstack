package com.pulsetrade.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class JwtServiceTest {

    private static final String SECRET = "unit-test-jwt-secret-32-bytes-minimum-key";
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void issueAndVerifyAdminTokenSucceeds() {
        Clock fixed = Clock.fixed(Instant.parse("2026-12-02T01:00:00Z"), ZoneOffset.UTC);
        JwtService jwt = new JwtService(SECRET, 3600L, mapper, fixed);

        String token = jwt.issueAdminToken("admin");
        assertThat(token.split("\\.")).hasSize(3);

        Optional<AuthPrincipal> verified = jwt.verify(token);
        assertThat(verified).isPresent();
        assertThat(verified.get().username()).isEqualTo("admin");
        assertThat(verified.get().role()).isEqualTo(AuthPrincipal.ROLE_ADMIN);
        assertThat(verified.get().isAdmin()).isTrue();
    }

    @Test
    void tamperedPayloadIsRejected() {
        Clock fixed = Clock.fixed(Instant.parse("2026-12-02T01:00:00Z"), ZoneOffset.UTC);
        JwtService jwt = new JwtService(SECRET, 3600L, mapper, fixed);

        String token = jwt.issueAdminToken("admin");
        String[] parts = token.split("\\.");
        String forgedPayload = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"sub\":\"hacker\",\"role\":\"ROLE_ADMIN\",\"iat\":1796173200,\"exp\":1999999999}"
                        .getBytes(StandardCharsets.UTF_8));
        String tampered = parts[0] + "." + forgedPayload + "." + parts[2];

        assertThat(jwt.verify(tampered)).isEmpty();
    }

    @Test
    void tamperedSignatureAndWrongSecretAreRejected() {
        Clock fixed = Clock.fixed(Instant.parse("2026-12-02T01:00:00Z"), ZoneOffset.UTC);
        JwtService issuer = new JwtService(SECRET, 3600L, mapper, fixed);
        JwtService otherSecret = new JwtService("another-different-secret-key-32bytes", 3600L, mapper, fixed);

        String token = issuer.issueAdminToken("admin");
        assertThat(otherSecret.verify(token)).isEmpty();

        String corruptedSig = token.substring(0, token.length() - 2) + "AA";
        assertThat(issuer.verify(corruptedSig)).isEmpty();
    }

    @Test
    void expiredTokenIsRejected() {
        Instant issuedAt = Instant.parse("2026-12-02T01:00:00Z");
        JwtService issuer = new JwtService(SECRET, 60L, mapper, Clock.fixed(issuedAt, ZoneOffset.UTC));
        String token = issuer.issueAdminToken("admin");

        JwtService afterExpiry = new JwtService(SECRET, 60L, mapper,
                Clock.fixed(issuedAt.plusSeconds(61), ZoneOffset.UTC));
        assertThat(afterExpiry.verify(token)).isEmpty();
    }

    @Test
    void resolvePrincipalDefaultsToGuestForMissingOrInvalidHeaders() {
        Clock fixed = Clock.fixed(Instant.parse("2026-12-02T01:00:00Z"), ZoneOffset.UTC);
        JwtService jwt = new JwtService(SECRET, 3600L, mapper, fixed);

        assertThat(jwt.resolvePrincipal(null).role()).isEqualTo(AuthPrincipal.ROLE_GUEST);
        assertThat(jwt.resolvePrincipal("").role()).isEqualTo(AuthPrincipal.ROLE_GUEST);
        assertThat(jwt.resolvePrincipal("Basic abc123").role()).isEqualTo(AuthPrincipal.ROLE_GUEST);
        assertThat(jwt.resolvePrincipal("Bearer not.a.valid.token").role()).isEqualTo(AuthPrincipal.ROLE_GUEST);

        String validToken = jwt.issueAdminToken("admin");
        AuthPrincipal admin = jwt.resolvePrincipal("Bearer " + validToken);
        assertThat(admin.isAdmin()).isTrue();
        assertThat(admin.username()).isEqualTo("admin");
    }
}
