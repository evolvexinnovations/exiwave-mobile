package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * 30 Dec (owner, WhatsApp "Channel admin invite"): an invited person becomes an admin only after accepting (7 days);
 * Transfer ownership goes to one of the channel's admins, and the old owner stays an admin.
 */
class ChannelAdminInvite1230IT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;
    @Autowired JdbcTemplate jdbc;

    private void token(Session s) throws Exception {
        putJson("/api/v1/devices/me/push-token", s, Map.of("pushToken", "ExponentPushToken[ai-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
    }

    private boolean pushed(Session to, String type) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < deadline) {
            if (outbox.findAll().stream().anyMatch(o -> o.getUserId().equals(to.userId()) && type.equals(o.getType()))) return true;
            Thread.sleep(100);
        }
        return false;
    }

    private String role(String id, Session s) throws Exception {
        JsonNode r = data(getAs("/api/v1/channels/" + id, s).andExpect(status(200)).andReturn()).get("myRole");
        return r == null || r.isNull() ? null : r.asText();
    }

    @Test
    void inviteThenAccept_decline_expire_revoke() throws Exception {
        Session owner = signUp(), fan = signUp(), fan2 = signUp(), fan3 = signUp(), stranger = signUp();
        String id = data(postJson("/api/v1/channels", owner, Map.of("name", "Hiring " + UUID.randomUUID().toString().substring(0, 6), "description", "")).andReturn()).get("id").asText();
        for (Session s : List.of(fan, fan2, fan3)) postJson("/api/v1/channels/" + id + "/follow", s).andExpect(status(200));
        token(owner); token(fan);

        // a follower can't invite; the owner can
        postJson("/api/v1/channels/" + id + "/admin-invites", fan, Map.of("userId", fan2.userId())).andExpect(status(403));
        JsonNode inv = data(postJson("/api/v1/channels/" + id + "/admin-invites", owner, Map.of("userId", fan.userId())).andExpect(status(200)).andReturn());
        String inviteId = inv.get("id").asText();
        assertThat(inv.get("status").asText()).isEqualTo("PENDING");
        assertThat(inv.get("inviteeName").asText()).isNotNull();
        assertThat(role(id, fan)).isNull(); // not an admin until they accept
        assertThat(pushed(fan, "channel.admin-invite")).isTrue();
        // inviting again gives the same invite
        assertThat(data(postJson("/api/v1/channels/" + id + "/admin-invites", owner, Map.of("userId", fan.userId())).andReturn()).get("id").asText()).isEqualTo(inviteId);

        // only the person invited (and the channel's admins) can see it; only they can accept
        getAs("/api/v1/channels/admin-invites/" + inviteId, stranger).andExpect(status(404));
        postJson("/api/v1/channels/admin-invites/" + inviteId + "/accept", stranger).andExpect(status(404));
        JsonNode mine = data(getAs("/api/v1/channels/admin-invites", fan).andExpect(status(200)).andReturn());
        assertThat(mine).hasSize(1);
        assertThat(mine.get(0).get("channelId").asText()).isEqualTo(id);

        postJson("/api/v1/channels/admin-invites/" + inviteId + "/accept", fan).andExpect(status(200));
        assertThat(role(id, fan)).isEqualTo("ADMIN");
        assertThat(pushed(owner, "channel.admin-accepted")).isTrue();
        postJson("/api/v1/channels/admin-invites/" + inviteId + "/accept", fan).andExpect(status(409));
        postJson("/api/v1/channels/" + id + "/admin-invites", owner, Map.of("userId", fan.userId())).andExpect(status(400)); // already an admin

        // declined → not an admin
        String i2 = data(postJson("/api/v1/channels/" + id + "/admin-invites", fan, Map.of("userId", fan2.userId())).andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/channels/admin-invites/" + i2 + "/decline", fan2).andExpect(status(200));
        assertThat(role(id, fan2)).isNull();

        // expired after 7 days
        String i3 = data(postJson("/api/v1/channels/" + id + "/admin-invites", owner, Map.of("userId", fan3.userId())).andReturn()).get("id").asText();
        jdbc.update("update channel_admin_invite set expires_at = now() - interval '1 minute' where id = ?", UUID.fromString(i3));
        assertThat(data(getAs("/api/v1/channels/admin-invites/" + i3, fan3).andReturn()).get("status").asText()).isEqualTo("EXPIRED");
        postJson("/api/v1/channels/admin-invites/" + i3 + "/accept", fan3).andExpect(status(409));
        assertThat(role(id, fan3)).isNull();

        // a new invite after expiry works; the owner can take it back
        String i4 = data(postJson("/api/v1/channels/" + id + "/admin-invites", owner, Map.of("userId", fan3.userId())).andExpect(status(200)).andReturn()).get("id").asText();
        assertThat(i4).isNotEqualTo(i3);
        JsonNode list = data(getAs("/api/v1/channels/" + id + "/admin-list", owner).andExpect(status(200)).andReturn());
        assertThat(list.get("admins").get(0).get("role").asText()).isEqualTo("OWNER");
        assertThat(list.get("pending")).hasSize(1);
        getAs("/api/v1/channels/" + id + "/admin-list", fan3).andExpect(status(403));
        deleteAs("/api/v1/channels/" + id + "/admin-invites/" + i4, owner).andExpect(status(200));
        postJson("/api/v1/channels/admin-invites/" + i4 + "/accept", fan3).andExpect(status(409));
    }

    @Test
    void transferOwnership_onlyToAnAdmin_oldOwnerStaysAdmin() throws Exception {
        Session owner = signUp(), admin = signUp(), fan = signUp();
        String id = data(postJson("/api/v1/channels", owner, Map.of("name", "Own " + UUID.randomUUID().toString().substring(0, 6), "description", "")).andReturn()).get("id").asText();
        postJson("/api/v1/channels/" + id + "/follow", fan).andExpect(status(200));
        token(admin);
        String inv = data(postJson("/api/v1/channels/" + id + "/admin-invites", owner, Map.of("userId", admin.userId())).andReturn()).get("id").asText();
        postJson("/api/v1/channels/admin-invites/" + inv + "/accept", admin).andExpect(status(200));

        postJson("/api/v1/channels/" + id + "/transfer-ownership", owner, Map.of("userId", fan.userId())).andExpect(status(400)); // not an admin
        postJson("/api/v1/channels/" + id + "/transfer-ownership", admin, Map.of("userId", admin.userId())).andExpect(status(403)); // only the owner
        postJson("/api/v1/channels/" + id + "/transfer-ownership", owner, Map.of("userId", admin.userId())).andExpect(status(200));

        assertThat(role(id, admin)).isEqualTo("OWNER");
        assertThat(role(id, owner)).isEqualTo("ADMIN");
        assertThat(data(getAs("/api/v1/channels/" + id + "/info", fan).andReturn()).get("ownerId").asText()).isEqualTo(admin.userId().toString());
        assertThat(pushed(admin, "channel.ownership")).isTrue();
        // the old owner can't transfer it any more, or remove admins; the new owner can
        postJson("/api/v1/channels/" + id + "/transfer-ownership", owner, Map.of("userId", admin.userId())).andExpect(status(403));
        deleteAs("/api/v1/channels/" + id + "/admins/" + owner.userId(), admin).andExpect(status(200));
        assertThat(role(id, owner)).isNull();
    }
}
