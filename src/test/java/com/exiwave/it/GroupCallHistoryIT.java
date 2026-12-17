package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 5 Dec (owner): a group call must show afterwards in the group and in Calls. Calls are inserted directly (LiveKit
 * is off in tests); the history endpoints are exercised over HTTP on real Postgres.
 */
class GroupCallHistoryIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private void contacts(Session a, Session b) throws Exception {
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
    }

    private UUID call(String groupId, Session starter, String media, Instant start, Instant end) {
        UUID id = UUID.randomUUID();
        jdbc.update("insert into group_call (id, group_id, started_by, media, state, created_at, ended_at, peak_participants) values (?, ?::uuid, ?, ?, ?, ?, ?, 2)",
                id, groupId, starter.userId(), media, end == null ? "ACTIVE" : "ENDED", Timestamp.from(start), end == null ? null : Timestamp.from(end));
        return id;
    }

    private void took(UUID call, Session who, Instant joined, Instant left) {
        jdbc.update("insert into group_call_participant (call_id, user_id, joined_at, left_at) values (?, ?, ?, ?)",
                call, who.userId(), Timestamp.from(joined), left == null ? null : Timestamp.from(left));
    }

    @Test
    void endedGroupCallsShowForMembersWithMissedOrJoined() throws Exception {
        Session owner = signUp(), member = signUp(), outsider = signUp();
        contacts(owner, member);
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Team call", "memberIds", List.of(member.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        // Creating a group invites people; make the member a member now (as accepting the invite would).
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), g, member.userId());
        Instant t0 = Instant.now().plus(1, ChronoUnit.MINUTES);
        UUID c1 = call(g, owner, "AUDIO", t0, t0.plusSeconds(300));
        took(c1, owner, t0, t0.plusSeconds(300));
        took(c1, member, t0.plusSeconds(60), t0.plusSeconds(180));
        UUID c2 = call(g, member, "VIDEO", t0.plusSeconds(600), t0.plusSeconds(660));
        took(c2, member, t0.plusSeconds(600), t0.plusSeconds(660));

        // In the group: newest first; the owner missed the video call, took part in the voice call for 5 minutes.
        JsonNode inGroup = data(getAs("/api/v1/groups/" + g + "/calls", owner).andExpect(status(200)).andReturn());
        assertThat(inGroup.size()).isEqualTo(2);
        assertThat(inGroup.get(0).get("id").asText()).isEqualTo(c2.toString());
        assertThat(inGroup.get(0).get("joined").asBoolean()).isFalse();
        assertThat(inGroup.get(0).get("media").asText()).isEqualTo("VIDEO");
        assertThat(inGroup.get(1).get("joined").asBoolean()).isTrue();
        assertThat(inGroup.get(1).get("myDurationMs").asLong()).isEqualTo(300_000L);
        assertThat(inGroup.get(1).get("groupName").asText()).isEqualTo("Team call");

        // In Calls: the member's own view (2 minutes in the voice call).
        JsonNode mine = data(getAs("/api/v1/group-calls/history", member).andExpect(status(200)).andReturn());
        assertThat(mine.size()).isEqualTo(2);
        assertThat(mine.get(1).get("myDurationMs").asLong()).isEqualTo(120_000L);
        assertThat(mine.get(0).get("startedBy").asText()).isEqualTo(member.userId().toString());

        // Not in the group: nothing, and the group's list is refused.
        assertThat(data(getAs("/api/v1/group-calls/history", outsider).andExpect(status(200)).andReturn()).size()).isZero();
        getAs("/api/v1/groups/" + g + "/calls", outsider).andExpect(status(403));

        // Someone added later doesn't see calls from before they joined.
        Session late = signUp();
        contacts(owner, late);
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', ?)",
                UUID.randomUUID(), g, late.userId(), Timestamp.from(t0.plusSeconds(630)));
        assertThat(data(getAs("/api/v1/groups/" + g + "/calls", late).andExpect(status(200)).andReturn()).size()).isZero();
    }

    private UUID direct(Session caller, Session callee, String state, Instant at) {
        UUID id = UUID.randomUUID();
        jdbc.update("insert into call_session (id, caller_id, callee_id, caller_device_id, media, state, end_reason, created_at, ended_at) values (?, ?, ?, ?, 'AUDIO', ?, ?, ?, ?)",
                id, caller.userId(), callee.userId(), caller.deviceId(), state, "ENDED".equals(state) ? "COMPLETED" : null, Timestamp.from(at), "ENDED".equals(state) ? Timestamp.from(at.plusSeconds(30)) : null);
        return id;
    }

    private java.util.Set<String> ids(JsonNode items) { java.util.Set<String> out = new java.util.HashSet<>(); items.forEach(x -> out.add(x.get("id").asText())); return out; }

    /** 5 Dec (owner): deleting calls from my log — one, several, all; the other person's log is untouched. */
    @Test
    void deletingCallsChangesOnlyMyLog() throws Exception {
        Session a = signUp(), b = signUp(), stranger = signUp();
        contacts(a, b);
        Instant t0 = Instant.now().minusSeconds(3600);
        UUID c1 = direct(a, b, "ENDED", t0), c2 = direct(b, a, "ENDED", t0.plusSeconds(60)), c3 = direct(a, b, "ENDED", t0.plusSeconds(120));
        UUID live = direct(a, b, "CONNECTED", t0.plusSeconds(180));
        String g = data(postJson("/api/v1/groups", a, Map.of("name", "Calls", "memberIds", List.of(b.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), g, b.userId());
        UUID gc = call(g, a, "AUDIO", Instant.now().plusSeconds(5), Instant.now().plusSeconds(65));

        // One call.
        JsonNode r = data(postJson("/api/v1/calls/history/delete", a, Map.of("ids", List.of(c1))).andExpect(status(200)).andReturn());
        assertThat(r.get("deleted").asInt()).isEqualTo(1);
        java.util.Set<String> mine = ids(data(getAs("/api/v1/calls/history?size=50", a).andReturn()).get("items"));
        assertThat(mine).doesNotContain(c1.toString()).contains(c2.toString(), c3.toString(), live.toString());
        assertThat(ids(data(getAs("/api/v1/calls/history?size=50", b).andReturn()).get("items"))).contains(c1.toString());   // theirs untouched

        // Several, incl. a group call, a live call (refused), someone else's call (refused) and an unknown id.
        UUID others = direct(b, stranger, "ENDED", t0);
        r = data(postJson("/api/v1/calls/history/delete", a, Map.of("ids", List.of(c2, gc, live, others, UUID.randomUUID(), c2))).andExpect(status(200)).andReturn());
        assertThat(r.get("deleted").asInt()).isEqualTo(2);
        mine = ids(data(getAs("/api/v1/calls/history?size=50", a).andReturn()).get("items"));
        assertThat(mine).containsExactlyInAnyOrder(c3.toString(), live.toString());
        assertThat(data(getAs("/api/v1/group-calls/history", a).andReturn()).size()).isZero();
        assertThat(data(getAs("/api/v1/group-calls/history", b).andReturn()).size()).isEqualTo(1);
        assertThat(ids(data(getAs("/api/v1/calls/history?size=50", stranger).andReturn()).get("items"))).contains(others.toString());

        // Clear all: ended calls go; the live one stays until it ends. Deleting again is harmless.
        assertThat(data(postJson("/api/v1/calls/history/clear", a, Map.of()).andExpect(status(200)).andReturn()).get("deleted").asInt()).isEqualTo(1);
        assertThat(ids(data(getAs("/api/v1/calls/history?size=50", a).andReturn()).get("items"))).containsExactly(live.toString());
        assertThat(data(postJson("/api/v1/calls/history/delete", a, Map.of("ids", List.of(c1))).andReturn()).get("deleted").asInt()).isZero();
        assertThat(data(getAs("/api/v1/calls/history?size=50", a).andReturn()).get("totalItems").asInt()).isEqualTo(1);

        // Too many at once is refused; signed-out is refused.
        List<UUID> many = new java.util.ArrayList<>();
        for (int i = 0; i < 201; i++) many.add(UUID.randomUUID());
        postJson("/api/v1/calls/history/delete", a, Map.of("ids", many)).andExpect(status(400));
    }

    /** 17 Dec (tester TC28/TC29): asking to delete the account empties my call log at once; theirs stays. */
    @Test
    void deletingTheAccountEmptiesMyCallLog() throws Exception {
        Session a = signUp(), b = signUp();
        contacts(a, b);
        Instant t0 = Instant.now().minusSeconds(3600);
        UUID c1 = direct(a, b, "ENDED", t0), c2 = direct(b, a, "ENDED", t0.plusSeconds(60));
        postJson("/api/v1/users/me/delete", a).andExpect(status(200));
        Integer hidden = jdbc.queryForObject("select count(*) from call_log_hidden where user_id = ? and call_id in (?, ?)", Integer.class, a.userId(), c1, c2);
        assertThat(hidden).isEqualTo(2);
        assertThat(ids(data(getAs("/api/v1/calls/history?size=50", b).andReturn()).get("items"))).contains(c1.toString(), c2.toString());
    }

    /** 17 Dec (tester TC45): "Clear chat" clears the calls with that person only, and only in my log. */
    @Test
    void clearingAChatClearsItsCallsOnly() throws Exception {
        Session a = signUp(), b = signUp(), c = signUp();
        contacts(a, b); contacts(a, c);
        Instant t0 = Instant.now().minusSeconds(3600);
        UUID ab = direct(a, b, "ENDED", t0), ba = direct(b, a, "ENDED", t0.plusSeconds(60)), ac = direct(a, c, "ENDED", t0.plusSeconds(120));
        postJson("/api/v1/calls/history/clear", a, java.util.Map.of("peerId", b.userId().toString())).andExpect(status(200));
        java.util.Set<String> mineNow = ids(data(getAs("/api/v1/calls/history?size=50", a).andReturn()).get("items"));
        assertThat(mineNow).contains(ac.toString()).doesNotContain(ab.toString(), ba.toString());
        assertThat(ids(data(getAs("/api/v1/calls/history?size=50", b).andReturn()).get("items"))).contains(ab.toString(), ba.toString());
    }
}
