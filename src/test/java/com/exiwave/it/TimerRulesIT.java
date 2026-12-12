package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 12 Dec (owner): Timer Rules end to end - validation against the server clock, active only in the period, automatic
 * expiry, one-to-one only (group messages, media, calls and adding to groups are never affected), isolated per user.
 */
class TimerRulesIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;

    private static final String CT = "ZTJlZQ==";

    private void contacts(Session a, Session b) throws Exception {
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
    }

    private org.springframework.test.web.servlet.ResultActions setTimer(Session s, String channel, Instant start, Instant end) throws Exception {
        return putJson("/api/v1/privacy/policy/timer/" + channel, s, Map.of("startsAt", start.toString(), "endsAt", end.toString()));
    }
    private org.springframework.test.web.servlet.ResultActions direct(Session from, Session to) throws Exception {
        return postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", to.userId(), "clientMessageId", "tr-" + UUID.randomUUID(),
                "contentType", "text", "ciphertext", CT, "deviceCiphertexts", Map.of()));
    }
    private org.springframework.test.web.servlet.ResultActions group(Session from, String groupId, String contentType) throws Exception {
        return postJson("/api/v1/messages/group", from, Map.of("groupId", groupId, "clientMessageId", "trg-" + UUID.randomUUID(), "contentType", contentType, "ciphertext", CT));
    }
    private JsonNode timers(Session s) throws Exception { return data(getAs("/api/v1/privacy/policy", s).andExpect(status(200)).andReturn()).get("timerRules"); }
    /** Moves a rule into the past directly (as if the time had passed) and drops the cached policy. */
    private void shift(Session s, Instant start, Instant end) {
        jdbc.update("update communication_policy set message_timer_start = ?, message_timer_end = ?, version = version + 1 where user_id = ?",
                Timestamp.from(start), Timestamp.from(end), s.userId());
        redis.delete("policy:" + s.userId());
    }

    @Test
    void validation_pastAndInvertedTimesRefused_futureAccepted() throws Exception {
        Session me = signUp();
        Instant now = Instant.now();
        setTimer(me, "MESSAGE", now.minus(Duration.ofDays(1)), now.plus(Duration.ofHours(1))).andExpect(status(400));        // past date
        setTimer(me, "MESSAGE", now.minus(Duration.ofMinutes(30)), now.plus(Duration.ofHours(1))).andExpect(status(400));    // past time today
        setTimer(me, "MESSAGE", now.plus(Duration.ofHours(3)), now.plus(Duration.ofHours(2))).andExpect(status(400));        // end before start
        setTimer(me, "MESSAGE", now.plus(Duration.ofHours(2)), now.plus(Duration.ofHours(2))).andExpect(status(400));        // end == start
        setTimer(me, "MESSAGE", now.plus(Duration.ofHours(1)), now.plus(Duration.ofDays(120))).andExpect(status(400));       // too long
        setTimer(me, "VIDEO_CALL", now.plus(Duration.ofHours(1)), now.plus(Duration.ofHours(2))).andExpect(status(400));     // not a timer channel
        putJson("/api/v1/privacy/policy/timer/MESSAGE", me, Map.of("startsAt", "not-a-date", "endsAt", "x")).andExpect(status(400));
        putJson("/api/v1/privacy/policy/timer/MESSAGE", me, Map.of()).andExpect(status(400));
        assertThat(timers(me)).isEmpty();

        JsonNode ok = data(setTimer(me, "MESSAGE", now.plus(Duration.ofHours(1)), now.plus(Duration.ofHours(3))).andExpect(status(200)).andReturn());
        assertThat(ok.get("timerRules").get(0).get("status").asText()).isEqualTo("SCHEDULED");
        assertThat(ok.get("serverTime").isTextual()).isTrue();
        // "now" from a phone a few seconds behind still counts as now.
        JsonNode nowRule = data(setTimer(me, "CALL", now.minusSeconds(20), now.plus(Duration.ofHours(1))).andExpect(status(200)).andReturn());
        assertThat(nowRule.get("timerRules").findValuesAsText("status")).contains("ACTIVE", "SCHEDULED");
    }

    @Test
    void activeOnlyForOneToOne_groupsUntouched_expiresByItself() throws Exception {
        Session me = signUp(), friend = signUp(), other = signUp();
        contacts(me, friend);
        String g = data(postJson("/api/v1/groups", friend, Map.of("name", "Exi Stars")).andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing", UUID.randomUUID(), g, me.userId());

        direct(friend, me).andExpect(status(200));                                             // before: normal
        Instant now = Instant.now();
        JsonNode v = data(setTimer(me, "MESSAGE", now, now.plus(Duration.ofHours(2))).andExpect(status(200)).andReturn());
        assertThat(v.get("timerRules").get(0).get("status").asText()).isEqualTo("ACTIVE");

        // Individual chat: held off, with the neutral "not at this time" reason.
        JsonNode err = json.readTree(direct(friend, me).andExpect(status(403)).andReturn().getResponse().getContentAsString());
        assertThat(err.toString()).contains("NOT_NOW");
        direct(me, friend).andExpect(status(200));                                             // my own outgoing chats are mine to use
        direct(friend, other).andExpect(status(200));                                          // other people's chats: isolated

        // Group: messages, media, adding people, group calls - all normal.
        group(friend, g, "text").andExpect(status(200));
        group(friend, g, "image").andExpect(status(200));
        Session newcomer = signUp();
        contacts(newcomer, friend);
        setTimer(newcomer, "MESSAGE", Instant.now(), Instant.now().plus(Duration.ofHours(1))).andExpect(status(200));
        JsonNode inv = data(postJson("/api/v1/groups/" + g + "/invites", friend, Map.of("userIds", List.of(newcomer.userId()))).andExpect(status(200)).andReturn());
        assertThat(inv.get("skipped").asInt()).as("a timer rule doesn't stop being added to a group").isZero();
        assertThat(inv.get("sent").asInt() + inv.get("invited").asInt()).isEqualTo(1);
        // Group calls never consult privacy at all; in tests LiveKit is off (409 "not available") - never a 403 refusal.
        int callStatus = postJson("/api/v1/groups/" + g + "/call", me, Map.of("media", "AUDIO")).andReturn().getResponse().getStatus();
        assertThat(callStatus).isIn(200, 409);

        // The period ends (time passes): normal messaging, nothing to switch off, status says so.
        shift(me, now.minus(Duration.ofHours(3)), now.minus(Duration.ofMinutes(1)));
        direct(friend, me).andExpect(status(200));
        assertThat(timers(me).get(0).get("status").asText()).isEqualTo("EXPIRED");

        // Turning it off removes it.
        setTimer(me, "MESSAGE", Instant.now(), Instant.now().plus(Duration.ofHours(1))).andExpect(status(200));
        direct(friend, me).andExpect(status(403));
        assertThat(data(deleteAs("/api/v1/privacy/policy/timer/MESSAGE", me).andExpect(status(200)).andReturn()).get("timerRules")).isEmpty();
        direct(friend, me).andExpect(status(200));
    }

    @Test
    void callRule_holdsOffOneToOneCallsOnly() throws Exception {
        Session me = signUp(), friend = signUp();
        contacts(me, friend);
        setTimer(me, "CALL", Instant.now(), Instant.now().plus(Duration.ofHours(1))).andExpect(status(200));
        postJson("/api/v1/calls", friend, Map.of("calleeId", me.userId(), "media", "AUDIO")).andExpect(status(403));
        direct(friend, me).andExpect(status(200));                                             // messages are a separate rule
    }
}
