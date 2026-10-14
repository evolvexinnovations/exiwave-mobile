package com.exiwave.common.security;

import java.security.Principal;
import java.util.UUID;

/** The principal behind every authenticated request and WebSocket session. */
public record AuthenticatedUser(UUID userId, UUID deviceId, UUID sessionId) implements Principal {
    @Override
    public String getName() {
        return userId.toString();
    }
}
