package com.exiwave.messaging.scheduled;

import java.time.Instant;

/** Test access to the package-private schedule window rule. */
public final class ScheduledRulesAccess {
    private ScheduledRulesAccess() {}
    public static void checkWhen(Instant sendAt, Instant now) { ScheduledMessageService.checkWhen(sendAt, now); }
}
