package com.exiwave.common.lifecycle;

import java.util.UUID;

/** Each domain contributes its user-visible records to the account data export. */
public interface AccountDataExporter {
    String domain();
    Object exportUserData(UUID userId);
}
