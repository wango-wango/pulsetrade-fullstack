package com.pulsetrade.auth;

import java.security.Principal;

/** Authenticated (or guest) caller identity for REST and STOMP RBAC routing. */
public record AuthPrincipal(String username, String role) implements Principal {
    public static final String ROLE_ADMIN = "ROLE_ADMIN";
    public static final String ROLE_GUEST = "ROLE_GUEST";

    public static AuthPrincipal guest() {
        return new AuthPrincipal("guest", ROLE_GUEST);
    }

    public boolean isAdmin() {
        return ROLE_ADMIN.equals(role);
    }

    @Override
    public String getName() {
        return username;
    }
}
