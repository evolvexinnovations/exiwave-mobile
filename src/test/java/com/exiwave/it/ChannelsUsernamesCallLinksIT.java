package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** Round 5 WhatsApp parity: Channels, usernames, change number, call links, 1,024-member groups. */
class ChannelsUsernamesCallLinksIT extends AbstractIT {

    @Test
    void channels_adminsPost_followersReadReactMute_othersCannotPost() throws Exception {
        Session owner = signUp(), fan = signUp(), stranger = signUp();
        String tag = "crk" + Long.toString(System.nanoTime(), 36);
        String name = "Cricket Daily " + tag;
        JsonNode ch = data(postJson("/api/v1/channels", owner, Map.of("name", name, "description", "Scores and news")).andExpect(status(200)).andReturn());
        String id = ch.get("id").asText();
        assertThat(ch.get("myRole").asText()).isEqualTo("OWNER");
        assertThat(ch.get("followers").asLong()).isEqualTo(1);

        // found in the directory by name, not yet followed
        JsonNode dir = data(getAs("/api/v1/channels/directory?q=" + tag.toUpperCase(), fan).andExpect(status(200)).andReturn());
        assertThat(dir.get("items")).hasSize(1);
        assertThat(dir.get("items").get(0).get("following").asBoolean()).isFalse();

        JsonNode f = data(postJson("/api/v1/channels/" + id + "/follow", fan).andExpect(status(200)).andReturn());
        assertThat(f.get("following").asBoolean()).isTrue();
        assertThat(f.get("followers").asLong()).isEqualTo(2);

        // only admins post; links must be http(s)
        postJson("/api/v1/channels/" + id + "/posts", fan, Map.of("text", "hi")).andExpect(status(403));
        postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "x", "linkUrl", "javascript:alert(1)")).andExpect(status(400));
        JsonNode post = data(postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "India won!", "linkUrl", "https://example.com/score")).andExpect(status(200)).andReturn());
        String postId = post.get("id").asText();

        // image on the post (tiny PNG header is enough for the type check)
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
        mvc.perform(auth(put("/api/v1/channels/" + id + "/posts/" + postId + "/image").contentType(MediaType.IMAGE_PNG).content(png), owner)).andExpect(status(200));
        getAs("/api/v1/channels/" + id + "/posts/" + postId + "/image", fan).andExpect(status(200));

        JsonNode r = data(putJson("/api/v1/channels/" + id + "/posts/" + postId + "/reaction", fan, Map.of("emoji", "🎉")).andExpect(status(200)).andReturn());
        assertThat(r.get("reactions").get("🎉").asLong()).isEqualTo(1);
        assertThat(r.get("myReaction").asText()).isEqualTo("🎉");

        JsonNode feed = data(getAs("/api/v1/channels/" + id + "/posts", fan).andExpect(status(200)).andReturn());
        assertThat(feed).hasSize(1);
        assertThat(feed.get(0).get("text").asText()).isEqualTo("India won!");
        assertThat(feed.get(0).get("hasImage").asBoolean()).isTrue();

        assertThat(data(patchJson("/api/v1/channels/" + id + "/follow", fan, Map.of("muted", true)).andExpect(status(200)).andReturn()).get("muted").asBoolean()).isTrue();

        // a channel can be reported
        postJson("/api/v1/reports", stranger, Map.of("channelId", id, "category", "SPAM")).andExpect(status(200));

        // the owner can't unfollow their own channel; a follower can
        deleteAs("/api/v1/channels/" + id + "/follow", owner).andExpect(status(400));
        deleteAs("/api/v1/channels/" + id + "/follow", fan).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/" + id, fan).andReturn()).get("following").asBoolean()).isFalse();

        // promoted admin can post; deleted channel disappears
        postJson("/api/v1/channels/" + id + "/admins", owner, Map.of("userId", stranger.userId().toString())).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/posts", stranger, Map.of("text", "Admin here")).andExpect(status(200));
        deleteAs("/api/v1/channels/" + id, stranger).andExpect(status(403));
        deleteAs("/api/v1/channels/" + id, owner).andExpect(status(200));
        getAs("/api/v1/channels/" + id, fan).andExpect(status(404));

        // 2 Dec: a deleted channel stays with its owner/admins, marked closed; only they can reopen it, and it is public again.
        JsonNode adminMine = data(getAs("/api/v1/channels/mine", stranger).andExpect(status(200)).andReturn());
        JsonNode closed = null;
        for (JsonNode c : adminMine) if (c.get("id").asText().equals(id)) closed = c;
        assertThat(closed).isNotNull();
        assertThat(closed.get("closedAt").isNull()).isFalse();
        assertThat(data(getAs("/api/v1/channels/directory?q=" + tag, fan).andReturn()).get("items").size()).isZero();
        postJson("/api/v1/channels/" + id + "/reopen", fan).andExpect(status(404));
        postJson("/api/v1/channels/" + id + "/posts", stranger, Map.of("text", "while closed")).andExpect(status(404));
        JsonNode reopened = data(postJson("/api/v1/channels/" + id + "/reopen", stranger).andExpect(status(200)).andReturn());
        assertThat(reopened.path("closedAt").isMissingNode() || reopened.path("closedAt").isNull()).isTrue();
        assertThat(data(getAs("/api/v1/channels/" + id, fan).andExpect(status(200)).andReturn()).get("name").asText()).isEqualTo(name);
        assertThat(data(getAs("/api/v1/channels/directory?q=" + tag, fan).andReturn()).get("items").size()).isEqualTo(1);
    }

    @Test
    void usernames_rulesUniquenessAndLookupWithoutPhone() throws Exception {
        Session a = signUp(), b = signUp();
        String u = "asha_" + Long.toString(System.nanoTime(), 36);
        putJson("/api/v1/users/me/username", a, Map.of("username", "ab")).andExpect(status(400));          // too short
        putJson("/api/v1/users/me/username", a, Map.of("username", "12345")).andExpect(status(400));       // needs a letter
        putJson("/api/v1/users/me/username", a, Map.of("username", ".asha")).andExpect(status(400));       // leading dot
        putJson("/api/v1/users/me/username", a, Map.of("username", "exiwave_help")).andExpect(status(400)); // reserved
        assertThat(data(getAs("/api/v1/users/username-available?u=" + u, b).andReturn()).get("available").asBoolean()).isTrue();
        assertThat(data(putJson("/api/v1/users/me/username", a, Map.of("username", "@" + u.toUpperCase())).andExpect(status(200)).andReturn()).get("username").asText()).isEqualTo(u);
        assertThat(data(getAs("/api/v1/users/me", a).andReturn()).get("username").asText()).isEqualTo(u);
        assertThat(data(getAs("/api/v1/users/username-available?u=" + u, b).andReturn()).get("available").asBoolean()).isFalse();
        putJson("/api/v1/users/me/username", b, Map.of("username", u)).andExpect(status(409));

        JsonNode found = data(getAs("/api/v1/users/by-username/@" + u, b).andExpect(status(200)).andReturn());
        assertThat(found.get("id").asText()).isEqualTo(a.userId().toString());
        assertThat(found.has("phoneNumber")).isFalse();
        assertThat(found.toString()).doesNotContain(a.phone().substring(1));

        // removing frees it
        putJson("/api/v1/users/me/username", a, Map.of("username", "")).andExpect(status(200));
        getAs("/api/v1/users/by-username/" + u, b).andExpect(status(404));
    }

    @Test
    void changeNumber_movesTheAccount_andRefusesTakenNumbers() throws Exception {
        Session a = signUp(), other = signUp();
        String newPhone = "+918" + String.format("%09d", (System.nanoTime() / 1000) % 1_000_000_000L);
        postJson("/api/v1/users/me/change-number/request", a, Map.of("phoneNumber", other.phone())).andExpect(status(409));
        postJson("/api/v1/users/me/change-number/request", a, Map.of("phoneNumber", a.phone())).andExpect(status(400));
        postJson("/api/v1/users/me/change-number/request", a, Map.of("phoneNumber", newPhone)).andExpect(status(200));
        postJson("/api/v1/users/me/change-number/verify", a, Map.of("phoneNumber", newPhone, "code", "000000")).andExpect(status(400));
        // someone else can't redeem a's code
        postJson("/api/v1/users/me/change-number/verify", other, Map.of("phoneNumber", newPhone, "code", "123456")).andExpect(status(400));
        JsonNode ok = data(postJson("/api/v1/users/me/change-number/verify", a, Map.of("phoneNumber", newPhone, "code", "123456")).andExpect(status(200)).andReturn());
        assertThat(ok.get("phoneNumber").asText()).isEqualTo(newPhone);
        // signing in with the new number lands in the same account
        Session again = signIn(newPhone, a.deviceId());
        assertThat(again.userId()).isEqualTo(a.userId());
    }

    @Test
    void callLinks_createPreviewScheduleRevoke_andBlockedPeopleCantSeeThem() throws Exception {
        Session host = signUp(), guest = signUp(), blocked = signUp();
        Instant at = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);
        Map<String, Object> req = new HashMap<>(Map.of("media", "video", "title", "Family call", "scheduledAt", at.toString()));
        JsonNode link = data(postJson("/api/v1/call-links", host, req).andExpect(status(200)).andReturn());
        String token = link.get("token").asText();
        assertThat(token).hasSizeGreaterThanOrEqualTo(20);
        assertThat(link.get("mine").asBoolean()).isTrue();

        postJson("/api/v1/call-links", host, Map.of("media", "fax")).andExpect(status(400));
        postJson("/api/v1/call-links", host, Map.of("media", "voice", "scheduledAt", Instant.now().minus(1, ChronoUnit.DAYS).toString())).andExpect(status(400));

        JsonNode pv = data(getAs("/api/v1/call-links/" + token, guest).andExpect(status(200)).andReturn());
        assertThat(pv.get("title").asText()).isEqualTo("Family call");
        assertThat(pv.get("mine").asBoolean()).isFalse();
        assertThat(pv.get("scheduledAt").asText().substring(0, 19)).isEqualTo(at.toString().substring(0, 19));

        // joining needs the conference server; in tests it isn't configured, so it says so plainly
        postJson("/api/v1/call-links/" + token + "/join", guest).andExpect(status(409));

        assertThat(data(getAs("/api/v1/call-links/mine", host).andReturn())).hasSize(1);

        putJson("/api/v1/contacts/blocks/" + blocked.userId(), host, Map.of()).andExpect(status(200));
        getAs("/api/v1/call-links/" + token, blocked).andExpect(status(404));

        deleteAs("/api/v1/call-links/id/" + link.get("id").asText(), guest).andExpect(status(403));
        deleteAs("/api/v1/call-links/id/" + link.get("id").asText(), host).andExpect(status(200));
        getAs("/api/v1/call-links/" + token, guest).andExpect(status(404));
    }
}
