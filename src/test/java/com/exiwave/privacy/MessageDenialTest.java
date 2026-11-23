package com.exiwave.privacy;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Row 117 (23 Nov 2026): the sender learns WHICH privacy setting refused the message, but never that they were blocked. */
class MessageDenialTest {
    @Test
    void selectedPeopleOnly_explainsExactly() {
        ApiException e = MessageDenial.exception(Decision.deny(Decision.Reason.NOT_SELECTED, 1));
        assertThat(e.code()).isEqualTo(ErrorCode.COMMUNICATION_NOT_ALLOWED);
        assertThat(e.details()).containsEntry("reason", "SELECTED_ONLY");
        assertThat(e.getMessage()).isEqualTo("You can't message this person right now. This person allows messages only from selected contacts. "
                + "You are not currently on their allowed contacts list.");
    }

    @Test
    void otherSettingsHaveTheirOwnReason() {
        assertThat(MessageDenial.publicReason(Decision.Reason.NOT_A_CONTACT)).isEqualTo("CONTACTS_ONLY");
        assertThat(MessageDenial.publicReason(Decision.Reason.UNKNOWN_REJECTED)).isEqualTo("CONTACTS_ONLY");
        assertThat(MessageDenial.publicReason(Decision.Reason.BASE_NOBODY)).isEqualTo("NOBODY");
        assertThat(MessageDenial.publicReason(Decision.Reason.OUTSIDE_SCHEDULE)).isEqualTo("NOT_NOW");
        assertThat(MessageDenial.publicReason(Decision.Reason.PERSON_OUTSIDE_WINDOW)).isEqualTo("NOT_NOW");
        assertThat(MessageDenial.publicReason(Decision.Reason.OVERRIDE_CLOSED)).isEqualTo("NOT_NOW");
        assertThat(MessageDenial.publicReason(Decision.Reason.SENDER_BLOCKED_RECIPIENT)).isEqualTo("YOU_BLOCKED");
    }

    @Test
    void blocksAndPersonalDenialsAreNeverRevealed() {
        for (Decision.Reason r : new Decision.Reason[]{Decision.Reason.BLOCKED_BY_RECIPIENT, Decision.Reason.PERSON_DENIED, Decision.Reason.RECIPIENT_UNAVAILABLE, null}) {
            ApiException e = MessageDenial.exception(r == null ? null : Decision.deny(r, 1));
            assertThat(e.details()).containsEntry("reason", "UNAVAILABLE");
            assertThat(e.getMessage()).isEqualTo("You can't message this person right now.");
        }
    }
}
