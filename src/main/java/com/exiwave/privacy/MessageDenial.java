package com.exiwave.privacy;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;

import java.util.Map;

/**
 * What a sender may be told when the recipient's privacy refuses a message (tester round 23 Nov, row 117).
 * The app shows an explanation per {@code details.reason}; the English sentence is also the error message so an
 * older app shows it as is. Blocks and per-person denials are NOT revealed: they read like "unavailable", exactly
 * as before, so nobody can find out that they were blocked.
 */
public final class MessageDenial {
    private MessageDenial() {}

    public static final String SELECTED_ONLY = "SELECTED_ONLY";
    public static final String CONTACTS_ONLY = "CONTACTS_ONLY";
    public static final String NOBODY = "NOBODY";
    public static final String NOT_NOW = "NOT_NOW";
    public static final String YOU_BLOCKED = "YOU_BLOCKED";
    public static final String UNAVAILABLE = "UNAVAILABLE";

    /** The reason the sender may see (never reveals that the recipient blocked or personally denied them). */
    public static String publicReason(Decision.Reason r) {
        if (r == null) return UNAVAILABLE;
        return switch (r) {
            case NOT_SELECTED -> SELECTED_ONLY;
            case NOT_A_CONTACT, UNKNOWN_REJECTED -> CONTACTS_ONLY;
            case BASE_NOBODY -> NOBODY;
            case OUTSIDE_SCHEDULE, PERSON_OUTSIDE_WINDOW, OVERRIDE_CLOSED, TIMER_RULE -> NOT_NOW;
            case SENDER_BLOCKED_RECIPIENT -> YOU_BLOCKED;
            default -> UNAVAILABLE;
        };
    }

    /** English sentence for a public reason (the app translates by reason). */
    public static String message(String publicReason) {
        String base = "You can't message this person right now.";
        return switch (publicReason) {
            case SELECTED_ONLY -> base + " This person allows messages only from selected contacts. You are not currently on their allowed contacts list.";
            case CONTACTS_ONLY -> base + " This person allows messages only from their contacts.";
            case NOBODY -> base + " This person isn't accepting messages from anyone at the moment.";
            case NOT_NOW -> base + " This person isn't accepting messages at this time. Please try again later.";
            case YOU_BLOCKED -> "You blocked this contact. Unblock them to send a message.";
            default -> base;
        };
    }

    /** The exception for a refused message: COMMUNICATION_NOT_ALLOWED with {@code details.reason}. */
    public static ApiException exception(Decision d) {
        String reason = publicReason(d == null ? null : d.reason());
        return new ApiException(ErrorCode.COMMUNICATION_NOT_ALLOWED, message(reason), Map.of("reason", reason));
    }
}
