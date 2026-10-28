package com.exiwave.presence;

import org.junit.jupiter.api.Test;

import static com.exiwave.presence.PresencePrivacy.LastSeen.*;
import static com.exiwave.presence.PresencePrivacy.Online;
import static org.assertj.core.api.Assertions.assertThat;

class PresenceRulesTest {
    @Test
    void lastSeen_matrix() {
        // rule, self, blocked, contact, excluded
        assertThat(PresenceRules.canSeeLastSeen(EVERYONE, false, false, false, false)).isTrue();
        assertThat(PresenceRules.canSeeLastSeen(EVERYONE, false, true, true, false)).as("blocks always hide").isFalse();
        assertThat(PresenceRules.canSeeLastSeen(CONTACTS, false, false, false, false)).isFalse();
        assertThat(PresenceRules.canSeeLastSeen(CONTACTS, false, false, true, false)).isTrue();
        assertThat(PresenceRules.canSeeLastSeen(CONTACTS_EXCEPT, false, false, true, true)).isFalse();
        assertThat(PresenceRules.canSeeLastSeen(CONTACTS_EXCEPT, false, false, true, false)).isTrue();
        assertThat(PresenceRules.canSeeLastSeen(CONTACTS_EXCEPT, false, false, false, false)).isFalse();
        assertThat(PresenceRules.canSeeLastSeen(NOBODY, false, false, true, false)).isFalse();
        assertThat(PresenceRules.canSeeLastSeen(NOBODY, true, false, false, false)).as("you always see your own").isTrue();
    }

    @Test
    void online_followsLastSeen_unlessEveryone_andBlocksAlwaysHide() {
        assertThat(PresenceRules.canSeeOnline(Online.SAME_AS_LAST_SEEN, false, false, false)).isFalse();
        assertThat(PresenceRules.canSeeOnline(Online.SAME_AS_LAST_SEEN, true, false, false)).isTrue();
        assertThat(PresenceRules.canSeeOnline(Online.EVERYONE, false, false, false)).isTrue();
        assertThat(PresenceRules.canSeeOnline(Online.EVERYONE, true, false, true)).isFalse();
        assertThat(PresenceRules.canSeeOnline(Online.EVERYONE, false, true, false)).isTrue();
    }
}
