package com.exiwave.privacy;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;

import java.util.Map;

/**
 * What a caller may be told when the person's call privacy refuses the call (tester 21 Dec, row 11: "This person
 * can't be called right now" didn't say that "Who can call me" is limited). Same rule as {@link MessageDenial}:
 * the reason is shared ({@code details.reason}, translated by the app; the English sentence is the error message
 * for older apps), but a block or a personal denial is never revealed — that still reads "can't be called right now".
 */
public final class CallDenial {
    private CallDenial() {}

    public static final String GENERIC = "This person can't be called right now.";

    public static String message(String publicReason) {
        return switch (publicReason) {
            case MessageDenial.SELECTED_ONLY -> "You can't call this person. They only accept calls from selected contacts, and you are not on their list.";
            case MessageDenial.CONTACTS_ONLY -> "You can't call this person. They only accept calls from their contacts.";
            case MessageDenial.NOBODY -> "You can't call this person. They aren't accepting calls from anyone at the moment.";
            case MessageDenial.NOT_NOW -> "You can't call this person right now. They aren't accepting calls at this time. Please try again later.";
            case MessageDenial.YOU_BLOCKED -> "You blocked this contact. Unblock them to call.";
            default -> GENERIC;
        };
    }

    /** COMMUNICATION_NOT_ALLOWED with {@code details.reason} (same reasons as messages). */
    public static ApiException exception(Decision d) {
        String reason = MessageDenial.publicReason(d == null ? null : d.reason());
        return new ApiException(ErrorCode.COMMUNICATION_NOT_ALLOWED, message(reason), Map.of("reason", reason));
    }
}
