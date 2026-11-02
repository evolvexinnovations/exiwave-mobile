package com.exiwave.groups;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** State rules of group invites, invite links and join requests. */
class GroupInviteEntitiesTest {
    private final Instant t = Instant.parse("2026-11-02T10:00:00Z");
    private final UUID g = UUID.randomUUID(), a = UUID.randomUUID(), b = UUID.randomUUID();

    @Test
    void inviteIsPendingUntilItExpiresOrIsDecided() {
        GroupInvite i = new GroupInvite(g, a, b, t, t.plusSeconds(60));
        assertThat(i.getId()).isNotNull();
        assertThat(i.getGroupId()).isEqualTo(g);
        assertThat(i.getInviterId()).isEqualTo(a);
        assertThat(i.getInviteeId()).isEqualTo(b);
        assertThat(i.getCreatedAt()).isEqualTo(t);
        assertThat(i.getExpiresAt()).isEqualTo(t.plusSeconds(60));
        assertThat(i.getState()).isEqualTo("PENDING");
        assertThat(i.isPending(t)).isTrue();
        assertThat(i.isPending(t.plusSeconds(59))).isTrue();
        assertThat(i.isPending(t.plusSeconds(60))).isFalse();
        i.setState("ACCEPTED");
        assertThat(i.getState()).isEqualTo("ACCEPTED");
        assertThat(i.isPending(t)).isFalse();
        assertThat(new GroupInvite(g, a, b, t, t).getId()).isNotEqualTo(i.getId());
    }

    @Test
    void inviteLinkResetsToANewToken() {
        GroupInviteLink l = new GroupInviteLink(g, "tok1", a, t);
        assertThat(l.getGroupId()).isEqualTo(g);
        assertThat(l.getToken()).isEqualTo("tok1");
        assertThat(l.getCreatedBy()).isEqualTo(a);
        assertThat(l.getCreatedAt()).isEqualTo(t);
        l.reset("tok2", b, t.plusSeconds(5));
        assertThat(l.getToken()).isEqualTo("tok2");
        assertThat(l.getCreatedBy()).isEqualTo(b);
        assertThat(l.getCreatedAt()).isEqualTo(t.plusSeconds(5));
        assertThat(l.getGroupId()).isEqualTo(g);
    }

    @Test
    void joinRequestIsPendingUntilDecided() {
        GroupJoinRequest r = new GroupJoinRequest(g, a, t);
        assertThat(r.getId()).isNotNull();
        assertThat(r.getGroupId()).isEqualTo(g);
        assertThat(r.getUserId()).isEqualTo(a);
        assertThat(r.getCreatedAt()).isEqualTo(t);
        assertThat(r.getState()).isEqualTo("PENDING");
        assertThat(r.isPending()).isTrue();
        r.decide("APPROVED", b, t.plusSeconds(1));
        assertThat(r.getState()).isEqualTo("APPROVED");
        assertThat(r.isPending()).isFalse();
    }
}
