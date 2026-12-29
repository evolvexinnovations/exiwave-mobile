package com.exiwave.it;

import com.exiwave.common.events.DomainEvents;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 28 Dec (tester row 29): Settings → Privacy → Phone number → Nobody took too long to apply for other people, because
 * their phones kept a cached copy of the profile (up to 10 minutes). Saving the setting now tells the people who saved
 * me ("profile.updated"), so they re-read the profile at once — and the re-read no longer carries the number.
 */
@RecordApplicationEvents
class PhonePrivacyFanoutIT extends AbstractIT {
    @Autowired ApplicationEvents events;

    private List<DomainEvents.RealtimeFrame> profileFrames() {
        return events.stream(DomainEvents.RealtimeFrame.class).filter(f -> "profile.updated".equals(f.type())).toList();
    }

    @Test
    void nobody_tellsWhoSavedMe_atOnce_andTheirReReadHasNoNumber() throws Exception {
        Session owner = signUp();
        Session friend = signUp();
        postJson("/api/v1/contacts", friend, Map.of("userId", owner.userId())).andExpect(status(200));
        assertThat(data(getAs("/api/v1/contacts/profile/" + owner.userId(), friend).andReturn()).get("phoneNumber").asText()).isNotBlank();

        events.clear();
        patchJson("/api/v1/users/me", owner, Map.of("phoneVisibility", "NOBODY")).andExpect(status(200));

        // the friend's phone is told right away (and my own devices)
        assertThat(profileFrames()).extracting(DomainEvents.RealtimeFrame::deviceId).contains(friend.deviceId(), owner.deviceId());
        assertThat(profileFrames()).allSatisfy(f -> {
            @SuppressWarnings("unchecked") Map<String, String> d = (Map<String, String>) f.payload();
            assertThat(d).containsEntry("userId", owner.userId().toString());
        });
        // ... and what it re-reads no longer has the number
        JsonNode p = data(getAs("/api/v1/contacts/profile/" + owner.userId(), friend).andReturn());
        assertThat(p.get("phoneNumber") == null || p.get("phoneNumber").isNull()).isTrue();
    }

    @Test
    void groupAddPrivacyAlone_tellsNobody() throws Exception {
        Session owner = signUp();
        Session friend = signUp();
        postJson("/api/v1/contacts", friend, Map.of("userId", owner.userId())).andExpect(status(200));
        events.clear();
        patchJson("/api/v1/users/me", owner, Map.of("groupAddVisibility", "CONTACTS")).andExpect(status(200));
        assertThat(profileFrames()).isEmpty();
    }
}
