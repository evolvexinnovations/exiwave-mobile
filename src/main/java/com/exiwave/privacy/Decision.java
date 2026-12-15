package com.exiwave.privacy;

/**
 * Result of a policy evaluation. Three independent answers:
 * {@code authorized} (may the attempt proceed at all), {@code notify} (may a push/ring be raised
 * now), and the {@code reason} for the dominant rule. Deliverability for messages equals
 * {@code authorized}; the message is queued even when {@code notify} is false.
 */
public record Decision(boolean authorized, boolean notifyAllowed, Reason reason, long policyVersion) {
    public enum Reason {
        ALLOWED,
        BLOCKED_BY_RECIPIENT,
        SENDER_BLOCKED_RECIPIENT,
        PERSON_DENIED,
        OVERRIDE_CLOSED,
        BASE_NOBODY,
        NOT_SELECTED,
        NOT_A_CONTACT,
        UNKNOWN_REJECTED,
        PERSON_OUTSIDE_WINDOW,
        OUTSIDE_SCHEDULE,
        /** 12 Dec: inside the recipient's Timer Rule period (one-to-one only). */
        TIMER_RULE,
        DO_NOT_DISTURB,
        QUIET_HOURS,
        RECIPIENT_UNAVAILABLE,
        SELF
    }

    public static Decision deny(Reason reason, long version) {
        return new Decision(false, false, reason, version);
    }

    public static Decision allow(boolean notify, Reason reason, long version) {
        return new Decision(true, notify, reason, version);
    }
}
