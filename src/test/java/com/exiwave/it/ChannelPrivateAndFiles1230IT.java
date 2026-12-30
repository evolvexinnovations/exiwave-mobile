package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * 30 Dec (web tester rows 33–37): asking to follow a private channel and admins approving it; followers listed only for
 * admins; admins making followers admins; files and voice messages on updates; the newest update's words in the list.
 */
class ChannelPrivateAndFiles1230IT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;

    private String privateChannel(Session owner) throws Exception {
        return data(postJson("/api/v1/channels", owner, Map.of("name", "Private " + UUID.randomUUID().toString().substring(0, 6), "description", "",
                "followPolicy", "INVITE")).andExpect(status(200)).andReturn()).get("id").asText();
    }

    /** Pushes are queued after the request commits: wait up to 5 s for them (like SpaceSettings1223IT). */
    private List<String> pushes(Session to, String type) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5_000;
        List<String> t = List.of();
        while (System.currentTimeMillis() < deadline) {
            t = outbox.findAll().stream().filter(o -> o.getUserId().equals(to.userId())).map(PushOutbox::getType).filter(type::equals).toList();
            if (!t.isEmpty()) { Thread.sleep(300); return outbox.findAll().stream().filter(o -> o.getUserId().equals(to.userId())).map(PushOutbox::getType).filter(type::equals).toList(); }
            Thread.sleep(100);
        }
        return t;
    }

    @Test
    void askToFollow_adminApproves_andTheyFollow() throws Exception {
        Session owner = signUp(), fan = signUp(), other = signUp();
        for (Session s : List.of(owner, fan))
            putJson("/api/v1/devices/me/push-token", s, Map.of("pushToken", "ExponentPushToken[jr-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
        String id = privateChannel(owner);
        postJson("/api/v1/channels/" + id + "/follow", fan).andExpect(status(403)); // invite only
        JsonNode v = data(postJson("/api/v1/channels/" + id + "/join-request", fan).andExpect(status(200)).andReturn());
        assertThat(v.get("joinRequested").asBoolean()).isTrue();
        assertThat(v.get("following").asBoolean()).isFalse();
        postJson("/api/v1/channels/" + id + "/join-request", fan).andExpect(status(200)); // asking twice: still one request, one push
        assertThat(pushes(owner, "channel.join-request")).hasSize(1);

        getAs("/api/v1/channels/" + id + "/join-requests", other).andExpect(status(403));
        JsonNode list = data(getAs("/api/v1/channels/" + id + "/join-requests", owner).andExpect(status(200)).andReturn());
        assertThat(list).hasSize(1);
        assertThat(list.get(0).get("userId").asText()).isEqualTo(fan.userId().toString());

        postJson("/api/v1/channels/" + id + "/join-requests/" + fan.userId() + "/approve", other).andExpect(status(403));
        postJson("/api/v1/channels/" + id + "/join-requests/" + fan.userId() + "/approve", owner).andExpect(status(200));
        JsonNode after = data(getAs("/api/v1/channels/" + id, fan).andExpect(status(200)).andReturn());
        assertThat(after.get("following").asBoolean()).isTrue();
        assertThat(after.get("joinRequested").asBoolean()).isFalse();
        assertThat(pushes(fan, "channel.join-approved")).hasSize(1);
        assertThat(data(getAs("/api/v1/channels/" + id + "/join-requests", owner).andReturn())).isEmpty();
    }

    @Test
    void declineAndCancel() throws Exception {
        Session owner = signUp(), a = signUp(), b = signUp();
        String id = privateChannel(owner);
        postJson("/api/v1/channels/" + id + "/join-request", a).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/join-request", b).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/join-requests/" + a.userId() + "/decline", owner).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/" + id, a).andReturn()).get("joinRequested").asBoolean()).isFalse();
        assertThat(data(deleteAs("/api/v1/channels/" + id + "/join-request", b).andExpect(status(200)).andReturn()).get("joinRequested").asBoolean()).isFalse();
        assertThat(data(getAs("/api/v1/channels/" + id + "/join-requests", owner).andReturn())).isEmpty();
        // an open channel needs no request
        String open = data(postJson("/api/v1/channels", owner, Map.of("name", "Open " + UUID.randomUUID().toString().substring(0, 6), "description", "")).andReturn()).get("id").asText();
        postJson("/api/v1/channels/" + open + "/join-request", a).andExpect(status(400));
    }

    @Test
    void followersOnlyForAdmins_andAdminsCanMakeAdmins() throws Exception {
        Session owner = signUp(), admin = signUp(), fan = signUp(), fan2 = signUp();
        String id = data(postJson("/api/v1/channels", owner, Map.of("name", "Team " + UUID.randomUUID().toString().substring(0, 6), "description", "")).andReturn()).get("id").asText();
        for (Session s : List.of(admin, fan, fan2)) postJson("/api/v1/channels/" + id + "/follow", s).andExpect(status(200));
        getAs("/api/v1/channels/" + id + "/followers", fan).andExpect(status(403)); // the count is in the channel itself, not the names
        assertThat(data(getAs("/api/v1/channels/" + id, fan).andReturn()).get("followers").asLong()).isEqualTo(4);

        postJson("/api/v1/channels/" + id + "/admins", fan, Map.of("userId", fan2.userId())).andExpect(status(403));
        postJson("/api/v1/channels/" + id + "/admins", owner, Map.of("userId", admin.userId())).andExpect(status(200));
        // the new admin manages people too: sees followers and promotes another follower
        assertThat(data(getAs("/api/v1/channels/" + id + "/followers", admin).andExpect(status(200)).andReturn()).get("items")).hasSize(4);
        postJson("/api/v1/channels/" + id + "/admins", admin, Map.of("userId", fan.userId())).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/" + id, fan).andReturn()).get("myRole").asText()).isEqualTo("ADMIN");
        // removing admins stays with the owner
        deleteAs("/api/v1/channels/" + id + "/admins/" + fan.userId(), admin).andExpect(status(403));
        deleteAs("/api/v1/channels/" + id + "/admins/" + fan.userId(), owner).andExpect(status(200));
    }

    @Test
    void fileAndVoiceUpdates_andTheListShowsTheNewest() throws Exception {
        Session owner = signUp(), fan = signUp();
        String id = data(postJson("/api/v1/channels", owner, Map.of("name", "Files " + UUID.randomUUID().toString().substring(0, 6), "description", "")).andReturn()).get("id").asText();
        postJson("/api/v1/channels/" + id + "/follow", fan).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "")).andExpect(status(400)); // nothing to post
        String post = data(postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "", "media", true)).andExpect(status(200)).andReturn()).get("id").asText();
        byte[] voice = new byte[] { 0x1a, 0x45, (byte) 0xdf, (byte) 0xa3, 1, 2, 3 };
        mvc.perform(auth(put("/api/v1/channels/" + id + "/posts/" + post + "/file?durationMs=4200").contentType("audio/webm").content(voice), fan)).andExpect(status(403));
        mvc.perform(auth(put("/api/v1/channels/" + id + "/posts/" + post + "/file?name=x.exe").contentType("application/x-msdownload").content(voice), owner)).andExpect(status(400));
        JsonNode pv = data(mvc.perform(auth(put("/api/v1/channels/" + id + "/posts/" + post + "/file?durationMs=4200").contentType("audio/webm").content(voice), owner))
                .andExpect(status(200)).andReturn());
        assertThat(pv.get("fileType").asText()).isEqualTo("audio/webm");
        assertThat(pv.get("durationMs").asInt()).isEqualTo(4200);
        byte[] got = mvc.perform(auth(get("/api/v1/channels/" + id + "/posts/" + post + "/file"), fan)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(got).isEqualTo(voice);
        assertThat(data(getAs("/api/v1/channels/mine", fan).andReturn()).findValues("lastPostText").stream().map(JsonNode::asText)).contains("🎤 Voice message");

        String doc = data(postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "Price list", "media", true)).andReturn()).get("id").asText();
        mvc.perform(auth(put("/api/v1/channels/" + id + "/posts/" + doc + "/file").param("name", "Prices Dec.pdf").contentType(MediaType.APPLICATION_PDF).content("%PDF-1.4".getBytes()), owner)).andExpect(status(200));
        var res = mvc.perform(auth(get("/api/v1/channels/" + id + "/posts/" + doc + "/file"), fan)).andExpect(status(200)).andReturn().getResponse();
        assertThat(res.getHeader("Content-Disposition")).contains("attachment").contains("Prices");
        JsonNode posts = data(getAs("/api/v1/channels/" + id + "/posts", fan).andReturn());
        assertThat(posts.get(0).get("fileName").asText()).isEqualTo("Prices Dec.pdf");
        assertThat(data(getAs("/api/v1/channels/" + id, fan).andReturn()).get("lastPostText").asText()).isEqualTo("Price list");
    }
}
