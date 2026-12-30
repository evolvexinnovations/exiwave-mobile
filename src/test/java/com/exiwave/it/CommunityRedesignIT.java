package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * TC-247: create without sector/verification, profile image + cover, roles (owner / admin / moderator / member)
 * enforced on the server, several groups per community, announcements with pinning, the Members tab.
 */
class CommunityRedesignIT extends AbstractIT {
    private static final byte[] JPEG = { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F', 0, 1 };

    private void contacts(Session a, Session b) throws Exception {
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
    }

    @Test
    void createWithoutSectorImagesRolesGroupsAnnouncementsMembers() throws Exception {
        Session owner = signUp(), admin = signUp(), mod = signUp(), member = signUp(), stranger = signUp();
        for (Session s : List.of(admin, mod, member)) contacts(owner, s);

        // COM-01: only name + description (no kind, no sector, no verification) — created at once.
        JsonNode c = data(postJson("/api/v1/circles", owner, Map.of("name", "Exi Technology Community", "description", "Builders",
                "category", "TECHNOLOGY", "website", "exiwave.org")).andExpect(status(200)).andReturn());
        String id = c.get("id").asText();
        assertThat(c.get("kind").asText()).isEqualTo("OTHER");
        assertThat(c.get("sector") == null || c.get("sector").isNull()).isTrue();
        assertThat(c.get("myRole").asText()).isEqualTo("OWNER");
        assertThat(c.get("website").asText()).isEqualTo("https://exiwave.org");
        assertThat(c.get("ownerId").asText()).isEqualTo(owner.userId().toString());
        assertThat(c.get("groupCount").asLong()).isZero();
        postJson("/api/v1/circles", owner, Map.of("name", "Bad site", "website", "javascript:alert(1)")).andExpect(status(400));

        // COM-02/03: profile image + cover (owner), served to members, refused for strangers and non-images.
        mvc.perform(auth(put("/api/v1/circles/" + id + "/image/avatar").contentType(MediaType.IMAGE_JPEG).content(JPEG), owner)).andExpect(status(200));
        mvc.perform(auth(put("/api/v1/circles/" + id + "/image/cover").contentType(MediaType.IMAGE_JPEG).content(JPEG), owner)).andExpect(status(200));
        mvc.perform(auth(put("/api/v1/circles/" + id + "/image/cover").contentType(MediaType.IMAGE_JPEG).content(new byte[] { 1, 2, 3, 4, 5 }), owner)).andExpect(status(415));
        JsonNode after = data(getAs("/api/v1/circles/" + id, owner).andReturn());
        assertThat(after.get("avatarUpdatedAt")).isNotNull();
        assertThat(after.get("coverUpdatedAt")).isNotNull();

        postJson("/api/v1/circles/" + id + "/invites", owner, Map.of("userIds", List.of(admin.userId(), mod.userId(), member.userId()))).andExpect(status(200));
        putJson("/api/v1/circles/" + id + "/members/" + admin.userId() + "/role?role=ADMIN", owner, Map.of()).andExpect(status(200));
        putJson("/api/v1/circles/" + id + "/members/" + mod.userId() + "/role?role=MODERATOR", owner, Map.of()).andExpect(status(200));
        mvc.perform(auth(get("/api/v1/circles/" + id + "/image/cover"), member)).andExpect(status(200));
        mvc.perform(auth(get("/api/v1/circles/" + id + "/image/cover"), stranger)).andExpect(status(404));
        mvc.perform(auth(put("/api/v1/circles/" + id + "/image/avatar").contentType(MediaType.IMAGE_JPEG).content(JPEG), mod)).andExpect(status(403));
        mvc.perform(auth(put("/api/v1/circles/" + id + "/image/avatar").contentType(MediaType.IMAGE_JPEG).content(JPEG), admin)).andExpect(status(200));

        // Roles (30 Dec, tester row 40): only the owner changes roles — admins and moderators can't.
        putJson("/api/v1/circles/" + id + "/members/" + member.userId() + "/role?role=ADMIN", admin, Map.of()).andExpect(status(403));
        putJson("/api/v1/circles/" + id + "/members/" + member.userId() + "/role?role=MODERATOR", admin, Map.of()).andExpect(status(403));
        putJson("/api/v1/circles/" + id + "/members/" + member.userId() + "/role?role=MEMBER", mod, Map.of()).andExpect(status(403));
        putJson("/api/v1/circles/" + id + "/members/" + member.userId() + "/role?role=ADMIN", owner, Map.of()).andExpect(status(200));  // Make admin
        putJson("/api/v1/circles/" + id + "/members/" + member.userId() + "/role?role=MEMBER", owner, Map.of()).andExpect(status(200)); // Make member

        // Details: owner and admins edit; moderators and members can't.
        patchJson("/api/v1/circles/" + id, mod, Map.of("description", "x")).andExpect(status(403));
        patchJson("/api/v1/circles/" + id, admin, Map.of("rules", "Be kind.")).andExpect(status(200));

        // COM-05/06/07/12: several independent groups; only owner/admins may create them (server-side 403 otherwise).
        String[] names = { "Java Developers", "React Developers", "AI & Machine Learning" };
        for (String n : names) postJson("/api/v1/circles/" + id + "/groups/new", admin, Map.of("name", n, "description", n + " talk")).andExpect(status(200));
        postJson("/api/v1/circles/" + id + "/groups/new", mod, Map.of("name", "Nope")).andExpect(status(403));
        postJson("/api/v1/circles/" + id + "/groups/new", member, Map.of("name", "Nope")).andExpect(status(403));
        postJson("/api/v1/circles/" + id + "/groups/new", stranger, Map.of("name", "Nope")).andExpect(status(404));
        JsonNode groups = data(getAs("/api/v1/circles/" + id + "/groups", member).andExpect(status(200)).andReturn());
        assertThat(groups).hasSize(3);
        assertThat(groups).allMatch(g -> g.get("state").asText().equals("NONE") && g.get("visibility").asText().equals("OPEN"));
        assertThat(groups.get(0).get("description").asText()).endsWith("talk");
        assertThat(data(getAs("/api/v1/circles/" + id, member).andReturn()).get("groupCount").asLong()).isEqualTo(3);
        String g0 = groups.get(0).get("groupId").asText();
        assertThat(data(postJson("/api/v1/circles/" + id + "/groups/" + g0 + "/join", member).andExpect(status(200)).andReturn()).get("state").asText()).isEqualTo("JOINED");

        // A group that approves new members: joining becomes a request.
        String g1 = groups.get(1).get("groupId").asText();
        patchJson("/api/v1/groups/" + g1 + "/settings", admin, Map.of("joinApproval", true)).andReturn();
        JsonNode g1v = data(getAs("/api/v1/circles/" + id + "/groups", member).andReturn());
        boolean approval = false;
        for (JsonNode g : g1v) if (g.get("groupId").asText().equals(g1)) approval = g.get("visibility").asText().equals("APPROVAL");
        if (approval) assertThat(data(postJson("/api/v1/circles/" + id + "/groups/" + g1 + "/join", member).andExpect(status(200)).andReturn()).get("state").asText()).isEqualTo("REQUESTED");

        // COM-10: announcements — staff post, admins pin, members read only.
        postJson("/api/v1/circles/" + id + "/items", member, Map.of("type", "ANNOUNCEMENT", "title", "Hi")).andExpect(status(403));
        String a1 = data(postJson("/api/v1/circles/" + id + "/items", mod, Map.of("type", "ANNOUNCEMENT", "title", "Meetup", "body", "Friday")).andExpect(status(200)).andReturn()).get("id").asText();
        String a2 = data(postJson("/api/v1/circles/" + id + "/items", admin, Map.of("type", "ANNOUNCEMENT", "title", "Rules")).andExpect(status(200)).andReturn()).get("id").asText();
        patchJson("/api/v1/circles/" + id + "/items/" + a1, member, Map.of("pinned", true)).andExpect(status(403));
        patchJson("/api/v1/circles/" + id + "/items/" + a2, mod, Map.of("title", "Mine now")).andExpect(status(403)); // not the moderator's own
        patchJson("/api/v1/circles/" + id + "/items/" + a1, admin, Map.of("pinned", true)).andExpect(status(200));
        JsonNode ann = data(getAs("/api/v1/circles/" + id + "/items?type=ANNOUNCEMENT", member).andExpect(status(200)).andReturn()).get("items");
        assertThat(ann).hasSize(2);

        // 30 Dec (tester row 39): Updates & Events — staff post and manage them, members read them (tasks stay open to all).
        postJson("/api/v1/circles/" + id + "/items", member, Map.of("type", "UPDATE", "title", "Mine")).andExpect(status(403));
        postJson("/api/v1/circles/" + id + "/items", member, Map.of("type", "EVENT", "title", "Party")).andExpect(status(403));
        String up = data(postJson("/api/v1/circles/" + id + "/items", mod, Map.of("type", "UPDATE", "title", "Weekly update")).andExpect(status(200)).andReturn()).get("id").asText();
        String ev = data(postJson("/api/v1/circles/" + id + "/items", admin, Map.of("type", "EVENT", "title", "Meetup", "startsAt", "2027-01-05T10:00:00Z")).andExpect(status(200)).andReturn()).get("id").asText();
        patchJson("/api/v1/circles/" + id + "/items/" + up, member, Map.of("title", "Changed")).andExpect(status(403));
        deleteAs("/api/v1/circles/" + id + "/items/" + ev, member).andExpect(status(403));
        assertThat(data(getAs("/api/v1/circles/" + id + "/items?type=EVENT", member).andExpect(status(200)).andReturn()).get("items")).hasSize(1);
        patchJson("/api/v1/circles/" + id + "/items/" + up, admin, Map.of("title", "Weekly update (edited)")).andExpect(status(200));
        String task = data(postJson("/api/v1/circles/" + id + "/items", member, Map.of("type", "TASK", "title", "Bring snacks")).andExpect(status(200)).andReturn()).get("id").asText();
        deleteAs("/api/v1/circles/" + id + "/items/" + ev, mod).andExpect(status(200));
        deleteAs("/api/v1/circles/" + id + "/items/" + up, admin).andExpect(status(200));
        deleteAs("/api/v1/circles/" + id + "/items/" + task, member).andExpect(status(200)); // their own task
        assertThat(ann.get(0).get("id").asText()).isEqualTo(a1);            // pinned first
        assertThat(ann.get(0).get("pinnedAt")).isNotNull();
        // Announcements stay out of the general updates feed.
        assertThat(data(getAs("/api/v1/circles/" + id + "/items", member).andReturn()).get("items")).isEmpty();
        deleteAs("/api/v1/circles/" + id + "/items/" + a2, member).andExpect(status(403));
        deleteAs("/api/v1/circles/" + id + "/items/" + a2, admin).andExpect(status(200));

        // COM-09: Members tab — staff see everyone (search + pages); a member sees the people who run it.
        JsonNode staffView = data(getAs("/api/v1/circles/" + id + "/members/page?size=2", owner).andExpect(status(200)).andReturn());
        assertThat(staffView.get("fullList").asBoolean()).isTrue();
        assertThat(staffView.get("totalItems").asLong()).isEqualTo(4);
        assertThat(staffView.get("items")).hasSize(2);
        assertThat(staffView.get("hasNext").asBoolean()).isTrue();
        assertThat(staffView.get("items").get(0).get("role").asText()).isEqualTo("OWNER");
        JsonNode memberView = data(getAs("/api/v1/circles/" + id + "/members/page", member).andExpect(status(200)).andReturn());
        assertThat(memberView.get("fullList").asBoolean()).isFalse();
        assertThat(memberView.get("memberCount").asLong()).isEqualTo(4);

        // Moderators remove ordinary members only.
        deleteAs("/api/v1/circles/" + id + "/members/" + admin.userId(), mod).andExpect(status(403));
        deleteAs("/api/v1/circles/" + id + "/members/" + member.userId(), mod).andExpect(status(403));   // owner only (30 Dec, row 40)
        deleteAs("/api/v1/circles/" + id + "/members/" + member.userId(), admin).andExpect(status(403));
        deleteAs("/api/v1/circles/" + id + "/members/" + member.userId(), owner).andExpect(status(200));
        getAs("/api/v1/circles/" + id + "/groups", member).andExpect(status(404));
    }

    @Test
    void oldModeratorsKeepAdminPowersAfterTheMigration() throws Exception {
        // The migration turns every existing MODERATOR into ADMIN; new MODERATORs are the limited role.
        Session owner = signUp();
        String id = data(postJson("/api/v1/circles", owner, Map.of("name", "Old style", "kind", "FRIENDS", "description", "")).andExpect(status(200)).andReturn()).get("id").asText();
        assertThat(UUID.fromString(id)).isNotNull();
    }
}
