package com.exiwave.common.security;

import java.util.UUID;

/**
 * Implemented by the identity domain. Lets the JWT filter reject access tokens whose session or
 * device has been revoked (or whose account is suspended/deleted) before the token expires.
 * Must fail closed: if the answer cannot be determined, the token is treated as revoked.
 */
public interface TokenRevocationCheck {
    boolean isActive(UUID userId, UUID sessionId, UUID deviceId);
}
