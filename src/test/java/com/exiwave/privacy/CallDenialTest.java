package com.exiwave.privacy;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** 21 Dec (tester row 11): a refused call says why — but never that the caller was blocked. */
class CallDenialTest {

    private static ApiException refused(Decision.Reason r) {
        return CallDenial.exception(Decision.deny(r, 1));
    }

    @Test
    void selectedOnlyIsExplained() {
        ApiException e = refused(Decision.Reason.NOT_SELECTED);
        assertThat(e.code()).isEqualTo(ErrorCode.COMMUNICATION_NOT_ALLOWED);
        assertThat(e.details()).containsEntry("reason", "SELECTED_ONLY");
        assertThat(e.getMessage()).contains("only accept calls from selected contacts").contains("not on their list");
    }

    @Test
    void contactsNobodyAndScheduleAreExplained() {
        assertThat(refused(Decision.Reason.NOT_A_CONTACT).details()).containsEntry("reason", "CONTACTS_ONLY");
        assertThat(refused(Decision.Reason.UNKNOWN_REJECTED).getMessage()).contains("only accept calls from their contacts");
        assertThat(refused(Decision.Reason.BASE_NOBODY).getMessage()).contains("aren't accepting calls from anyone");
        assertThat(refused(Decision.Reason.OUTSIDE_SCHEDULE).details()).containsEntry("reason", "NOT_NOW");
        assertThat(refused(Decision.Reason.TIMER_RULE).getMessage()).contains("try again later");
    }

    @Test
    void blocksAndPersonalDenialsStayHidden() {
        for (Decision.Reason r : new Decision.Reason[]{Decision.Reason.BLOCKED_BY_RECIPIENT, Decision.Reason.PERSON_DENIED, Decision.Reason.RECIPIENT_UNAVAILABLE}) {
            ApiException e = refused(r);
            assertThat(e.getMessage()).isEqualTo("This person can't be called right now.");
            assertThat(e.details()).containsEntry("reason", "UNAVAILABLE");
        }
    }

    @Test
    void callerWhoBlockedThemIsTold() {
        assertThat(refused(Decision.Reason.SENDER_BLOCKED_RECIPIENT).getMessage()).isEqualTo("You blocked this contact. Unblock them to call.");
    }
}
