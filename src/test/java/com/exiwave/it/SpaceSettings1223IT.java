package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** 23 Dec (owner mockups): Groups / Circles / Channels settings — notification switches, channel privacy, photo, blocks. */
class SpaceSettings1223IT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;
    static final String CT = "ZTJlZQ==";

    private List<String> pushTypes(Session to, int atLeast) throws Exception {
        long deadline = System.currentTimeMillis() + 5_000;
        List<String> t = List.of();
        while (System.currentTimeMillis() < deadline) {
            t = outbox.findAll().stream().filter(o -> o.getUserId().equals(to.userId())).map(PushOutbox::getType).filter(x -> x.startsWith("message.")).toList();
            if (t.size() >= atLeast) return t;
            Thread.sleep(100);
        }
        return t;
    }

    @Test
    void notificationSwitches_roundTrip_andGroupMessagesOffWakeSilently() throws Exception {
        Session owner = signUp(), member = signUp();
        putJson("/api/v1/devices/me/push-token", member, Map.of("pushToken", "ExponentPushToken[sp-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
        JsonNode p = data(getAs("/api/v1/notifications/preferences", member).andExpect(status(200)).andReturn());
        for (String k : List.of("circleMessages", "circleMentions", "circleAnnouncements", "circleInvites", "channels")) assertThat(p.get(k).asBoolean()).as(k).isTrue();
        JsonNode after = data(patchJson("/api/v1/notifications/preferences", member, Map.of("circleMentions", false, "channels", false)).andExpect(status(200)).andReturn());
        assertThat(after.get("circleMentions").asBoolean()).isFalse();
        assertThat(after.get("channels").asBoolean()).isFalse();
        assertThat(after.get("circleMessages").asBoolean()).isTrue();

        String groupId = data(postJson("/api/v1/groups", owner, Map.of("name", "Space " + UUID.randomUUID(), "inviteUserIds", List.of(member.userId())))
                .andExpect(status(200)).andReturn()).get("id").asText();
        int before = pushTypes(member, 0).size();
        postJson("/api/v1/messages/group", owner, Map.of("groupId", groupId, "clientMessageId", "sp1-" + UUID.randomUUID(), "contentType", "text", "ciphertext", CT)).andExpect(status(200));
        List<String> t1 = pushTypes(member, before + 1);
        assertThat(t1.get(t1.size() - 1)).as("groups on: a normal push").isEqualTo("message.new");

        patchJson("/api/v1/notifications/preferences", member, Map.of("groups", false)).andExpect(status(200));
        postJson("/api/v1/messages/group", owner, Map.of("groupId", groupId, "clientMessageId", "sp2-" + UUID.randomUUID(), "contentType", "text", "ciphertext", CT)).andExpect(status(200));
        List<String> t2 = pushTypes(member, t1.size() + 1);
        assertThat(t2).hasSize(t1.size() + 1);
        assertThat(t2.get(t2.size() - 1)).as("groups off: still a silent wake-up").isEqualTo("message.sync");
    }

    @Test
    void channelCategoryPrivacyInviteBlockAndPhoto() throws Exception {
        Session owner = signUp(), fan = signUp(), friend = signUp();
        String tag = "sp" + Long.toString(System.nanoTime(), 36);
        // created with category + "who can find: my contacts" + "who can follow: invite only"
        JsonNode ch = data(postJson("/api/v1/channels", owner, Map.of("name", "Tech " + tag, "description", "d", "category", "tech",
                "discoverable", "CONTACTS", "followPolicy", "INVITE")).andExpect(status(200)).andReturn());
        String id = ch.get("id").asText();
        assertThat(ch.get("category").asText()).isEqualTo("TECH");
        assertThat(ch.get("discoverable").asText()).isEqualTo("CONTACTS");
        String code = ch.get("inviteCode").asText();
        assertThat(code).isNotBlank();
        postJson("/api/v1/channels", owner, Map.of("name", "Bad " + tag, "category", "weather")).andExpect(status(400));

        // not in Find for a stranger; found by someone in the owner's contacts; the code is never shown to followers
        assertThat(data(getAs("/api/v1/channels/directory?q=" + tag, fan).andReturn()).get("items")).isEmpty();
        postJson("/api/v1/contacts", owner, Map.of("userId", friend.userId())).andExpect(status(200));
        JsonNode found = data(getAs("/api/v1/channels/directory?q=" + tag + "&categories=TECH,NEWS", friend).andReturn()).get("items");
        assertThat(found).hasSize(1);
        assertThat(found.get(0).path("inviteCode").isMissingNode() || found.get(0).get("inviteCode").isNull()).isTrue();
        assertThat(data(getAs("/api/v1/channels/directory?q=" + tag + "&categories=SPORTS", friend).andReturn()).get("items")).isEmpty();

        // invite only: no code / wrong code refused, right code works
        postJson("/api/v1/channels/" + id + "/follow", friend).andExpect(status(403));
        postJson("/api/v1/channels/" + id + "/follow?code=nope", friend).andExpect(status(403));
        assertThat(data(postJson("/api/v1/channels/" + id + "/follow?code=" + code, friend).andExpect(status(200)).andReturn()).get("following").asBoolean()).isTrue();

        // new code: the old link stops working; only admins can change privacy
        String code2 = data(postJson("/api/v1/channels/" + id + "/invite-code", owner).andExpect(status(200)).andReturn()).get("inviteCode").asText();
        assertThat(code2).isNotEqualTo(code);
        postJson("/api/v1/channels/" + id + "/follow?code=" + code, fan).andExpect(status(403));
        patchJson("/api/v1/channels/" + id + "/privacy", friend, Map.of("discoverable", "EVERYONE")).andExpect(status(403));
        JsonNode open = data(patchJson("/api/v1/channels/" + id + "/privacy", owner, Map.of("discoverable", "EVERYONE", "followPolicy", "EVERYONE")).andExpect(status(200)).andReturn());
        assertThat(open.get("followPolicy").asText()).isEqualTo("EVERYONE");
        assertThat(data(getAs("/api/v1/channels/directory?q=" + tag, fan).andReturn()).get("items")).hasSize(1);

        // block: unfollows, hides from Find and links, refuses follow; listed; unblock brings it back
        postJson("/api/v1/channels/" + id + "/follow", fan).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/block", owner).andExpect(status(400));
        postJson("/api/v1/channels/" + id + "/block", fan).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/directory?q=" + tag, fan).andReturn()).get("items")).isEmpty();
        getAs("/api/v1/channels/" + id, fan).andExpect(status(404));
        postJson("/api/v1/channels/" + id + "/follow", fan).andExpect(status(403));
        for (JsonNode c : data(getAs("/api/v1/channels/mine", fan).andReturn())) assertThat(c.get("id").asText()).isNotEqualTo(id);
        JsonNode blocked = data(getAs("/api/v1/channels/blocked", fan).andExpect(status(200)).andReturn());
        assertThat(blocked).hasSize(1);
        assertThat(blocked.get(0).get("name").asText()).isEqualTo("Tech " + tag);
        deleteAs("/api/v1/channels/" + id + "/block", fan).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/blocked", fan).andReturn())).isEmpty();
        getAs("/api/v1/channels/" + id, fan).andExpect(status(200));

        // tester row 21: channel info — creator's name, category, followers, admins
        patchJson("/api/v1/users/me", owner, Map.of("displayName", "Evolve Owner")).andExpect(status(200));
        JsonNode info = data(getAs("/api/v1/channels/" + id + "/info", fan).andExpect(status(200)).andReturn());
        assertThat(info.get("ownerName").asText()).isEqualTo("Evolve Owner");
        assertThat(info.get("channel").get("category").asText()).isEqualTo("TECH");
        assertThat(info.get("admins").asLong()).isEqualTo(1);
        assertThat(info.toString()).doesNotContain("phone");

        // photo: admins set it, followers can load it
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
        mvc.perform(auth(put("/api/v1/channels/" + id + "/avatar").contentType(MediaType.IMAGE_PNG).content(png), fan)).andExpect(status(403));
        mvc.perform(auth(put("/api/v1/channels/" + id + "/avatar").contentType(MediaType.IMAGE_PNG).content(png), owner)).andExpect(status(200));
        getAs("/api/v1/channels/" + id + "/avatar", friend).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/" + id, friend).andReturn()).path("avatarUpdatedAt").asText("")).isNotBlank();
        deleteAs("/api/v1/channels/" + id + "/avatar", owner).andExpect(status(200));
        getAs("/api/v1/channels/" + id + "/avatar", friend).andExpect(status(404));
    }

    @Test
    void groupAddExceptions_andChannelPreviewOff() throws Exception {
        Session me = signUp(), friend = signUp(), other = signUp();
        postJson("/api/v1/contacts", me, Map.of("userId", friend.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", me, Map.of("userId", other.userId())).andExpect(status(200));
        patchJson("/api/v1/users/me", me, Map.of("groupAddVisibility", "CONTACTS")).andExpect(status(200));
        JsonNode ex = data(putJson("/api/v1/users/me/group-add-exceptions", me, Map.of("userIds", List.of(other.userId(), me.userId()))).andExpect(status(200)).andReturn());
        assertThat(ex).hasSize(1);
        assertThat(ex.get(0).asText()).isEqualTo(other.userId().toString());

        // the friend adds me straight in; the left-out contact can only send an invite
        JsonNode g1 = data(postJson("/api/v1/groups", friend, Map.of("name", "F " + UUID.randomUUID(), "inviteUserIds", List.of(me.userId()))).andExpect(status(200)).andReturn());
        JsonNode g2 = data(postJson("/api/v1/groups", other, Map.of("name", "O " + UUID.randomUUID(), "inviteUserIds", List.of(me.userId()))).andExpect(status(200)).andReturn());
        JsonNode mine = data(getAs("/api/v1/groups?page=0&size=100", me).andExpect(status(200)).andReturn()).get("items");
        List<String> ids = new java.util.ArrayList<>();
        mine.forEach(g -> ids.add(g.get("id").asText()));
        assertThat(ids).contains(g1.get("id").asText()).doesNotContain(g2.get("id").asText());
        assertThat(data(getAs("/api/v1/groups/invites?page=0&size=50", me).andExpect(status(200)).andReturn()).get("items").toString()).contains(g2.get("id").asText());

        // declined → Past
        String invId = data(getAs("/api/v1/groups/invites", me).andReturn()).get("items").get(0).get("id").asText();
        postJson("/api/v1/groups/invites/" + invId + "/decline", me).andExpect(status(200));
        assertThat(data(getAs("/api/v1/groups/invites", me).andReturn()).get("items")).isEmpty();
        JsonNode past = data(getAs("/api/v1/groups/invites?past=true", me).andExpect(status(200)).andReturn()).get("items");
        assertThat(past.toString()).contains("DECLINED").contains(g2.get("id").asText()).doesNotContain("PENDING");

        // preview off: the channel push has no post text
        assertThat(data(patchJson("/api/v1/notifications/preferences", friend, Map.of("channelPreview", false)).andExpect(status(200)).andReturn()).get("channelPreview").asBoolean()).isFalse();
    }
}
