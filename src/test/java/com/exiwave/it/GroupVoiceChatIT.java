package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Drop-in group voice chats with LiveKit configured (dummy test credentials; no media server is contacted). */
@TestPropertySource(properties = {
        "exiwave.calls.livekit.url=wss://livekit.test.invalid",
        "exiwave.calls.livekit.api-key=APItestkey",
        "exiwave.calls.livekit.api-secret=" + GroupVoiceChatIT.SECRET})
class GroupVoiceChatIT extends AbstractIT {
    static final String SECRET = "test-livekit-secret-0123456789abcdef";

    @Autowired JdbcTemplate jdbc;
    @Autowired com.exiwave.calls.voicechat.GroupVoiceChatService voiceChats;

    private String group(Session owner, Session... members) throws Exception {
        return data(postJson("/api/v1/groups", owner, Map.of("name", "Choir", "inviteUserIds", Arrays.stream(members).map(Session::userId).toList()))
                .andExpect(status(200)).andReturn()).get("id").asText();
    }

    private static List<String> ids(JsonNode arr) {
        List<String> out = new ArrayList<>();
        arr.forEach(n -> out.add(n.asText()));
        return out;
    }

    private JsonNode get(String g, Session s) throws Exception {
        return data(getAs("/api/v1/groups/" + g + "/voice-chat", s).andExpect(status(200)).andReturn());
    }

    @Test
    void startDropInLeave_audioOnlyToken_lastOneOutEndsIt() throws Exception {
        Session a = signUp(), b = signUp(), c = signUp();
        String g = group(a, b, c);
        assertThat(get(g, b).get("active").asBoolean()).isFalse();
        assertThat(get(g, b).has("startedAt")).isFalse();

        JsonNode started = data(postJson("/api/v1/groups/" + g + "/voice-chat", a).andExpect(status(200)).andReturn());
        assertThat(started.get("room").asText()).isEqualTo("vchat-" + g);
        assertThat(started.get("url").asText()).isEqualTo("wss://livekit.test.invalid");
        assertThat(ids(started.get("participants"))).containsExactly(a.userId().toString());
        String startedAt = started.get("startedAt").asText();

        Claims claims = Jwts.parser().verifyWith(Keys.hmacShaKeyFor(SECRET.getBytes(StandardCharsets.UTF_8))).build()
                .parseSignedClaims(started.get("token").asText()).getPayload();
        assertThat(claims.getSubject()).isEqualTo(a.userId().toString());
        assertThat(claims.getIssuer()).isEqualTo("APItestkey");
        @SuppressWarnings("unchecked") Map<String, Object> video = claims.get("video", Map.class);
        assertThat(video).containsEntry("room", "vchat-" + g).containsEntry("roomJoin", true);
        assertThat(video.get("canPublishSources")).isEqualTo(List.of("microphone"));

        // b drops in: same room and start time, both listed
        JsonNode joined = data(postJson("/api/v1/groups/" + g + "/voice-chat", b).andExpect(status(200)).andReturn());
        assertThat(joined.get("room").asText()).isEqualTo("vchat-" + g);
        assertThat(joined.get("startedAt").asText()).isEqualTo(startedAt);
        assertThat(ids(joined.get("participants"))).containsExactly(a.userId().toString(), b.userId().toString());
        // joining twice is fine
        postJson("/api/v1/groups/" + g + "/voice-chat", b).andExpect(status(200));

        JsonNode now = get(g, c);
        assertThat(now.get("active").asBoolean()).isTrue();
        assertThat(now.get("startedAt").asText()).isEqualTo(startedAt);
        assertThat(ids(now.get("participants"))).containsExactly(a.userId().toString(), b.userId().toString());

        // c is not in it: leaving is a no-op
        assertThat(ids(data(deleteAs("/api/v1/groups/" + g + "/voice-chat/me", c).andExpect(status(200)).andReturn()).get("participants"))).hasSize(2);

        JsonNode afterA = data(deleteAs("/api/v1/groups/" + g + "/voice-chat/me", a).andExpect(status(200)).andReturn());
        assertThat(afterA.get("active").asBoolean()).isTrue();
        assertThat(ids(afterA.get("participants"))).containsExactly(b.userId().toString());

        JsonNode afterB = data(deleteAs("/api/v1/groups/" + g + "/voice-chat/me", b).andExpect(status(200)).andReturn());
        assertThat(afterB.get("active").asBoolean()).isFalse();
        assertThat(get(g, a).get("active").asBoolean()).isFalse();
        assertThat(jdbc.queryForObject("select end_reason from group_voice_chat where group_id = ?::uuid", String.class, g)).isEqualTo("last_left");

        // a new one can start again
        JsonNode again = data(postJson("/api/v1/groups/" + g + "/voice-chat", c).andExpect(status(200)).andReturn());
        assertThat(ids(again.get("participants"))).containsExactly(c.userId().toString());
        assertThat(jdbc.queryForObject("select count(*) from group_voice_chat where group_id = ?::uuid", Integer.class, g)).isEqualTo(2);
    }

    @Test
    void outsidersAndFormerMembersAreRefused_andLeavingTheGroupTakesYouOut() throws Exception {
        Session owner = signUp(), member = signUp(), stranger = signUp(), removed = signUp();
        String g = group(owner, member, removed);
        postJson("/api/v1/groups/" + g + "/voice-chat", owner).andExpect(status(200));
        postJson("/api/v1/groups/" + g + "/voice-chat", member).andExpect(status(200));
        postJson("/api/v1/groups/" + g + "/voice-chat", removed).andExpect(status(200));

        for (Session s : List.of(stranger)) {
            postJson("/api/v1/groups/" + g + "/voice-chat", s).andExpect(status(403));
            getAs("/api/v1/groups/" + g + "/voice-chat", s).andExpect(status(403));
            deleteAs("/api/v1/groups/" + g + "/voice-chat/me", s).andExpect(status(403));
        }
        // unknown group
        postJson("/api/v1/groups/" + UUID.randomUUID() + "/voice-chat", owner).andExpect(status(403));

        // a member who leaves the group is dropped from the voice chat and refused afterwards
        postJson("/api/v1/groups/" + g + "/leave", member).andExpect(status(200));
        assertThat(ids(get(g, owner).get("participants"))).doesNotContain(member.userId().toString());
        postJson("/api/v1/groups/" + g + "/voice-chat", member).andExpect(status(403));
        getAs("/api/v1/groups/" + g + "/voice-chat", member).andExpect(status(403));
        deleteAs("/api/v1/groups/" + g + "/voice-chat/me", member).andExpect(status(403));

        // removed by an admin: same
        deleteAs("/api/v1/groups/" + g + "/members/" + removed.userId(), owner).andExpect(status(200));
        assertThat(ids(get(g, owner).get("participants"))).containsExactly(owner.userId().toString());
        postJson("/api/v1/groups/" + g + "/voice-chat", removed).andExpect(status(403));

        // deleting the group ends its voice chat
        deleteAs("/api/v1/groups/" + g, owner).andExpect(status(200));
        assertThat(jdbc.queryForObject("select end_reason from group_voice_chat where group_id = ?::uuid", String.class, g)).isEqualTo("group_deleted");
    }

    @Test
    void capOf32() throws Exception {
        Session owner = signUp(), late = signUp();
        String g = group(owner, late);
        postJson("/api/v1/groups/" + g + "/voice-chat", owner).andExpect(status(200));
        UUID chatId = jdbc.queryForObject("select id from group_voice_chat where group_id = ?::uuid and ended_at is null", UUID.class, g);
        // fill the room with 31 more (dummy) accounts directly, then a real member is refused
        List<Session> extra = new ArrayList<>();
        for (int i = 0; i < 31; i++) extra.add(signUp());
        for (Session s : extra) jdbc.update("insert into group_voice_chat_participant (chat_id, user_id, joined_at) values (?, ?, now())", chatId, s.userId());
        JsonNode full = body(postJson("/api/v1/groups/" + g + "/voice-chat", late).andExpect(status(409)).andReturn());
        assertThat(full.get("message").asText()).isEqualTo("This voice chat is full.");
        assertThat(ids(get(g, owner).get("participants"))).hasSize(32);
        // the owner (already in) can still rejoin
        postJson("/api/v1/groups/" + g + "/voice-chat", owner).andExpect(status(200));
    }

    @Test
    void sweepEndsAChatEmptyFor60Minutes() throws Exception {
        Session owner = signUp(), member = signUp();
        String g = group(owner, member);
        postJson("/api/v1/groups/" + g + "/voice-chat", member).andExpect(status(200));
        // member removed while in it → chat is empty but still running
        deleteAs("/api/v1/groups/" + g + "/members/" + member.userId(), owner).andExpect(status(200));
        JsonNode v = get(g, owner);
        assertThat(v.get("active").asBoolean()).isTrue();
        assertThat(v.get("participants")).isEmpty();

        voiceChats.sweep();
        assertThat(get(g, owner).get("active").asBoolean()).isTrue();          // not yet an hour
        jdbc.update("update group_voice_chat set empty_since = ? where group_id = ?::uuid and ended_at is null",
                Timestamp.from(Instant.now().minus(61, ChronoUnit.MINUTES)), UUID.fromString(g));
        voiceChats.sweep();
        assertThat(get(g, owner).get("active").asBoolean()).isFalse();
        assertThat(jdbc.queryForObject("select end_reason from group_voice_chat where group_id = ?::uuid", String.class, g)).isEqualTo("empty");
    }
}
