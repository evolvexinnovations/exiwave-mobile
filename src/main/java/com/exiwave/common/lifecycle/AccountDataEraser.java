package com.exiwave.common.lifecycle;

import java.util.UUID;

/**
 * Each domain that stores per-user data implements this so account deletion is complete and
 * reviewable: the lifecycle service calls every eraser inside one transaction.
 */
public interface AccountDataEraser {
    String domain();
    void eraseUserData(UUID userId);
}
