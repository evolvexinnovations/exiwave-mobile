package com.exiwave.it;

import com.exiwave.messaging.scheduled.ScheduledMessageService;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 3 Dec (owner): who may create groups in a circle; channel admins see followers; channel verification;
 * scheduled messages. Real Postgres + the HTTP API.
 */
class OwnerRequests1203IT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ScheduledMessageService scheduled;

    private void contacts(Session a, Session b) throws Exception {
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
    }

    // ------------------------------------------------------------------ circles

    @Test
    void circleGroupCreationFollowsTheCirclesSetting() throws Exception {
        Session owner = signUp(), mod = signUp(), member = signUp();
        contacts(owner, mod); contacts(owner, member);
        // Only a name is needed (photo, cover, description optional) — and a forgiving website check.
        JsonNode c = data(postJson("/api/v1/circles", owner, Map.of("name", "Ward 12", "website", "ward12.gov.in/")).andExpect(status(200)).andReturn());
        String id = c.get("id").asText();
        assertThat(c.get("website").asText()).isEqualTo("https://ward12.gov.in/");
        assertThat(c.get("groupCreatePolicy").asText()).isEqualTo("ADMINS");
        assertThat(c.get("canCreateGroups").asBoolean()).isTrue();
        postJson("/api/v1/circles", owner, Map.of("name", "Bad site", "website", "not a site")).andExpect(status(400));
        postJson("/api/v1/circles/" + id + "/invites", owner, Map.of("userIds", List.of(mod.userId(), member.userId()))).andExpect(status(200));
        postJson("/api/v1/circles/" + id + "/accept", mod).andReturn();
        postJson("/api/v1/circles/" + id + "/accept", member).andReturn();
        putJson("/api/v1/circles/" + id + "/members/" + mod.userId() + "/role?role=MODERATOR", owner, Map.of()).andExpect(status(200));

        // Default: owner and admins only.
        assertThat(data(getAs("/api/v1/circles/" + id, member).andExpect(status(200)).andReturn()).get("canCreateGroups").asBoolean()).isFalse();
        postJson("/api/v1/circles/" + id + "/groups/new", member, Map.of("name", "Members' group")).andExpect(status(403));
        postJson("/api/v1/circles/" + id + "/groups/new", mod, Map.of("name", "Mods' group")).andExpect(status(403));
        postJson("/api/v1/circles/" + id + "/groups/new", owner, Map.of("name", "Owner's group")).andExpect(status(200));

        // Only owner/admins change the setting.
        patchJson("/api/v1/circles/" + id, member, Map.of("groupCreatePolicy", "MEMBERS")).andExpect(status(403));
        patchJson("/api/v1/circles/" + id, owner, Map.of("groupCreatePolicy", "EVERYONE")).andExpect(status(400));

        // Moderators too.
        patchJson("/api/v1/circles/" + id, owner, Map.of("groupCreatePolicy", "MODERATORS")).andExpect(status(200));
        postJson("/api/v1/circles/" + id + "/groups/new", mod, Map.of("name", "Mods' group")).andExpect(status(200));
        postJson("/api/v1/circles/" + id + "/groups/new", member, Map.of("name", "Members' group")).andExpect(status(403));

        // Every member.
        JsonNode v = data(patchJson("/api/v1/circles/" + id, owner, Map.of("groupCreatePolicy", "MEMBERS")).andExpect(status(200)).andReturn());
        assertThat(v.get("groupCreatePolicy").asText()).isEqualTo("MEMBERS");
        assertThat(data(getAs("/api/v1/circles/" + id, member).andExpect(status(200)).andReturn()).get("canCreateGroups").asBoolean()).isTrue();
        postJson("/api/v1/circles/" + id + "/groups/new", member, Map.of("name", "Members' group")).andExpect(status(200));
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'CIRCLE_GROUP_POLICY_CHANGED' and target_id = ?", Integer.class, id)).isEqualTo(2);
    }

    // ------------------------------------------------------------------ channels

    @Test
    void channelAdminsSeeFollowersByNameNeverPhone() throws Exception {
        Session owner = signUp(), f1 = signUp(), f2 = signUp();
        String ch = data(postJson("/api/v1/channels", owner, Map.of("name", "Ward news")).andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/channels/" + ch + "/follow", f1).andExpect(status(200));
        postJson("/api/v1/channels/" + ch + "/follow", f2).andExpect(status(200));
        JsonNode page = data(getAs("/api/v1/channels/" + ch + "/followers", owner).andExpect(status(200)).andReturn());
        assertThat(page.get("items")).hasSize(3);   // owner follows their own channel
        Set<String> ids = new HashSet<>();
        page.get("items").forEach(i -> ids.add(i.get("userId").asText()));
        assertThat(ids).contains(f1.userId().toString(), f2.userId().toString());
        assertThat(page.get("items").get(2).get("role").asText()).isEqualTo("OWNER");   // newest first: owner followed first
        String raw = getAs("/api/v1/channels/" + ch + "/followers", owner).andReturn().getResponse().getContentAsString();
        assertThat(raw).doesNotContain(f1.phone()).doesNotContain(f2.phone()).doesNotContain("phoneNumber");
        // Followers can't list each other.
        getAs("/api/v1/channels/" + ch + "/followers", f1).andExpect(status(403));
    }

    @Test
    void channelVerificationRequestReviewBadgeAndRename() throws Exception {
        Session owner = signUp(), follower = signUp(), reviewer = signUp();
        String ch = data(postJson("/api/v1/channels", owner, Map.of("name", "City Police")).andExpect(status(200)).andReturn()).get("id").asText();
        String base = "/api/v1/channels/" + ch + "/verification";
        // Only the owner applies; a website or an official e-mail is needed.
        postJson(base, follower, Map.of("orgName", "City Police", "category", "GOVERNMENT", "website", "citypolice.gov.in")).andExpect(status(403));
        postJson(base, owner, Map.of("orgName", "City Police", "category", "GOVERNMENT")).andExpect(status(400));
        postJson(base, owner, Map.of("orgName", "City Police", "category", "ROYALTY", "website", "citypolice.gov.in")).andExpect(status(400));
        JsonNode applied = data(postJson(base, owner, Map.of("orgName", "City Police", "category", "government", "website", "citypolice.gov.in",
                "officialEmail", "PRO@citypolice.gov.in", "note", "Official channel")).andExpect(status(200)).andReturn());
        assertThat(applied.get("latest").get("status").asText()).isEqualTo("PENDING");
        assertThat(applied.get("latest").get("officialEmail").asText()).isEqualTo("pro@citypolice.gov.in");
        postJson(base, owner, Map.of("orgName", "City Police", "category", "GOVERNMENT", "website", "citypolice.gov.in")).andExpect(status(409));

        // Reviewers only.
        getAs("/api/v1/channels/verification/queue", owner).andExpect(status(403));
        jdbc.update("insert into platform_role (user_id, role, granted_at) values (?, 'VERIFICATION_REVIEWER', now())", reviewer.userId());
        JsonNode queue = data(getAs("/api/v1/channels/verification/queue", reviewer).andExpect(status(200)).andReturn());
        String reqId = null;
        for (JsonNode r : queue.get("items")) if (r.get("channelId").asText().equals(ch)) reqId = r.get("id").asText();
        assertThat(reqId).isNotNull();
        // A rejection needs a reason; then approve.
        postJson("/api/v1/channels/verification/" + reqId + "/decision", reviewer, Map.of("approve", false)).andExpect(status(400));
        JsonNode ok = data(postJson("/api/v1/channels/verification/" + reqId + "/decision", reviewer, Map.of("approve", true)).andExpect(status(200)).andReturn());
        assertThat(ok.get("status").asText()).isEqualTo("APPROVED");
        JsonNode view = data(getAs("/api/v1/channels/" + ch, follower).andExpect(status(200)).andReturn());
        assertThat(view.get("verified").asBoolean()).isTrue();
        assertThat(view.get("verifiedOrgName").asText()).isEqualTo("City Police");
        postJson("/api/v1/channels/verification/" + reqId + "/decision", reviewer, Map.of("approve", true)).andExpect(status(409));

        // Renaming a verified channel removes the badge.
        patchJson("/api/v1/channels/" + ch, owner, Map.of("name", "City Police Official")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/" + ch, follower).andExpect(status(200)).andReturn()).get("verified").asBoolean()).isFalse();
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action in ('CHANNEL_VERIFIED','CHANNEL_VERIFICATION_REMOVED_RENAME') and target_id = ?", Integer.class, ch)).isEqualTo(2);
    }

    @Test
    void reviewersCantApproveTheirOwnChannel() throws Exception {
        Session reviewer = signUp();
        jdbc.update("insert into platform_role (user_id, role, granted_at) values (?, 'VERIFICATION_REVIEWER', now())", reviewer.userId());
        String ch = data(postJson("/api/v1/channels", reviewer, Map.of("name", "My own")).andExpect(status(200)).andReturn()).get("id").asText();
        String reqId = data(postJson("/api/v1/channels/" + ch + "/verification", reviewer, Map.of("orgName", "Me", "category", "OTHER", "website", "me.example.com"))
                .andExpect(status(200)).andReturn()).get("latest").get("id").asText();
        postJson("/api/v1/channels/verification/" + reqId + "/decision", reviewer, Map.of("approve", true)).andExpect(status(403));
    }

    // ------------------------------------------------------------------ scheduled messages

    private Map<String, Object> directReq(Session from, Session to, String cid) throws Exception {
        Map<String, Object> per = new HashMap<>();
        data(getAs("/api/v1/messages/keys/" + to.userId(), from).andExpect(status(200)).andReturn()).get("devices")
                .forEach(d -> per.put(d.get("deviceId").asText(), "c2VhbGVk"));
        return Map.of("recipientUserId", to.userId(), "clientMessageId", cid, "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per);
    }

    private void giveKeys(Session s) {
        jdbc.update("update device set identity_key = 'aWRlbnRpdHk=', signed_prekey = 'c3Br' where id = ?", s.deviceId());
    }

    private void makeDue(String id) {
        jdbc.update("update scheduled_message set send_at = now() - interval '1 second' where id = ?", UUID.fromString(id));
    }

    private JsonNode item(Session s, String id) throws Exception {
        for (JsonNode n : data(getAs("/api/v1/messages/scheduled", s).andExpect(status(200)).andReturn())) if (n.get("id").asText().equals(id)) return n;
        return null;
    }

    @Test
    void scheduledDirectMessageIsSentAtItsTime() throws Exception {
        Session a = signUp(), b = signUp();
        contacts(a, b); giveKeys(b);
        String cid = "sch-" + UUID.randomUUID();
        Instant at = Instant.now().plus(2, ChronoUnit.HOURS);
        // Too soon / too far.
        postJson("/api/v1/messages/scheduled", a, Map.of("sendAt", Instant.now().plusSeconds(10).toString(), "direct", directReq(a, b, cid))).andExpect(status(400));
        postJson("/api/v1/messages/scheduled", a, Map.of("sendAt", Instant.now().plus(31, ChronoUnit.DAYS).toString(), "direct", directReq(a, b, cid))).andExpect(status(400));
        JsonNode s = data(postJson("/api/v1/messages/scheduled", a, Map.of("sendAt", at.toString(), "direct", directReq(a, b, cid))).andExpect(status(200)).andReturn());
        String id = s.get("id").asText();
        assertThat(s.get("status").asText()).isEqualTo("SCHEDULED");
        assertThat(s.get("fromThisDevice").asBoolean()).isTrue();
        // A retry from the phone is the same schedule.
        assertThat(data(postJson("/api/v1/messages/scheduled", a, Map.of("sendAt", at.toString(), "direct", directReq(a, b, cid))).andExpect(status(200)).andReturn())
                .get("id").asText()).isEqualTo(id);
        // Nothing reaches B before the time.
        scheduled.sendDue();
        assertThat(syncCount(b, cid)).isZero();
        // Move it, then let it fall due.
        patchJson("/api/v1/messages/scheduled/" + id, a, Map.of("sendAt", Instant.now().plus(3, ChronoUnit.HOURS).toString())).andExpect(status(200));
        makeDue(id);
        scheduled.sendDue();
        assertThat(item(a, id).get("status").asText()).isEqualTo("SENT");
        assertThat(item(a, id).get("envelopeId").isNull()).isFalse();
        assertThat(syncCount(b, cid)).isEqualTo(1);
        // Running again never sends twice; a sent one can't be cancelled.
        scheduled.sendDue();
        assertThat(syncCount(b, cid)).isEqualTo(1);
        deleteAs("/api/v1/messages/scheduled/" + id, a).andExpect(status(409));
        // Strangers can't see or touch it.
        deleteAs("/api/v1/messages/scheduled/" + id, b).andExpect(status(404));
    }

    @Test
    void cancelledMessageIsNeverSentAndNewDeviceMeansNeedsPhone() throws Exception {
        Session a = signUp(), b = signUp();
        contacts(a, b); giveKeys(b);
        String c1 = "sch-" + UUID.randomUUID();
        String id1 = data(postJson("/api/v1/messages/scheduled", a, Map.of("sendAt", Instant.now().plus(1, ChronoUnit.HOURS).toString(), "direct", directReq(a, b, c1)))
                .andExpect(status(200)).andReturn()).get("id").asText();
        deleteAs("/api/v1/messages/scheduled/" + id1, a).andExpect(status(200));
        makeDue(id1);
        scheduled.sendDue();
        assertThat(item(a, id1).get("status").asText()).isEqualTo("CANCELLED");
        assertThat(syncCount(b, c1)).isZero();

        // B changes keys after it was scheduled → not sent, the sender's phone has to send it.
        String c2 = "sch-" + UUID.randomUUID();
        String id2 = data(postJson("/api/v1/messages/scheduled", a, Map.of("sendAt", Instant.now().plus(1, ChronoUnit.HOURS).toString(), "direct", directReq(a, b, c2)))
                .andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("update device set key_version = key_version + 1 where id = ?", b.deviceId());
        makeDue(id2);
        scheduled.sendDue();
        JsonNode n = item(a, id2);
        assertThat(n.get("status").asText()).isEqualTo("NEEDS_PHONE");
        assertThat(syncCount(b, c2)).isZero();
        // The phone sends it itself and says so.
        JsonNode sent = data(postJson("/api/v1/messages/direct", a, directReq(a, b, c2)).andExpect(status(200)).andReturn());
        assertThat(data(postJson("/api/v1/messages/scheduled/" + id2 + "/sent", a, Map.of("envelopeId", sent.get("envelopeId").asText())).andExpect(status(200)).andReturn())
                .get("status").asText()).isEqualTo("SENT");
    }

    @Test
    void scheduledGroupMessageAndBlockedSenderFails() throws Exception {
        Session a = signUp(), b = signUp(), c = signUp();
        contacts(a, b); contacts(a, c); giveKeys(b);
        String g = data(postJson("/api/v1/groups", a, Map.of("name", "Trip", "inviteUserIds", List.of(b.userId(), c.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        Map<String, Object> per = new HashMap<>();
        for (Session m : List.of(b, c)) data(getAs("/api/v1/messages/keys/" + m.userId(), a).andExpect(status(200)).andReturn()).get("devices")
                .forEach(d -> per.put(d.get("deviceId").asText(), "c2VhbGVk"));
        String cid = "schg-" + UUID.randomUUID();
        String id = data(postJson("/api/v1/messages/scheduled", a, Map.of("sendAt", Instant.now().plus(1, ChronoUnit.HOURS).toString(),
                "group", Map.of("groupId", g, "clientMessageId", cid, "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per))).andExpect(status(200)).andReturn()).get("id").asText();
        makeDue(id);
        scheduled.sendDue();
        assertThat(item(a, id).get("status").asText()).isEqualTo("SENT");
        assertThat(syncCount(b, cid)).isEqualTo(1);
        // Someone outside the group can't schedule into it.
        Session x = signUp();
        postJson("/api/v1/messages/scheduled", x, Map.of("sendAt", Instant.now().plus(1, ChronoUnit.HOURS).toString(),
                "group", Map.of("groupId", g, "clientMessageId", "schx-" + UUID.randomUUID(), "contentType", "text", "ciphertext", "ZTJlZQ=="))).andExpect(status(403));

        // B blocks A after A scheduled a direct message: at send time the normal rules refuse it → FAILED.
        String c3 = "sch-" + UUID.randomUUID();
        String id3 = data(postJson("/api/v1/messages/scheduled", a, Map.of("sendAt", Instant.now().plus(1, ChronoUnit.HOURS).toString(), "direct", directReq(a, b, c3)))
                .andExpect(status(200)).andReturn()).get("id").asText();
        putJson("/api/v1/contacts/blocks/" + a.userId(), b, Map.of()).andExpect(status(200));
        makeDue(id3);
        scheduled.sendDue();
        JsonNode failed = item(a, id3);
        assertThat(failed.get("status").asText()).isEqualTo("FAILED");
        assertThat(failed.get("failureReason").asText()).isNotBlank();
        assertThat(syncCount(b, c3)).isZero();
    }

    private int syncCount(Session s, String cid) throws Exception {
        int n = 0;
        for (JsonNode e : data(getAs("/api/v1/messages/sync?limit=200", s).andExpect(status(200)).andReturn()).get("envelopes"))
            if (cid.equals(e.get("clientMessageId").asText())) n++;
        return n;
    }
}
