package com.exiwave.transfer;

import java.util.UUID;

/**
 * Who may download a transfer pinned to a status: answered by the status module (audience rule,
 * contacts, blocks, expiry). Declared here so the transfer module does not depend on the status module.
 */
public interface StatusMediaAccess {
    boolean canViewStatus(UUID statusId, UUID viewer);
}
