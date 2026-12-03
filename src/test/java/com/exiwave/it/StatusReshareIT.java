package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * TC-253 status resharing: only when the author allows it; preview data = the original's; attribution; one reshare
 * per person; never shown to anyone the original author didn't allow; switching sharing off or deleting the original
 * hides reshares; the resharer can remove theirs.
 */
class StatusReshareIT extends AbstractIT {
    private static final String CT = "eyJ0ZXh0IjoiaGkifQ==";

    private void contacts(Session a, Session b) throws Exception {
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
    }

    private UUID post(Session author, boolean allowShare) throws Exception {
        return UUID.fromString(data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS", "allowShare", allowShare))
                .andExpect(status(200)).andReturn()).get("id").asText());
    }

    private JsonNode feed(Session s) throws Exception { return data(getAs("/api/v1/status/feed", s).andExpect(status(200)).andReturn()); }

    private JsonNode itemBy(JsonNode feed, Session author) {
        for (JsonNode i : feed) if (i.get("authorId").asText().equals(author.userId().toString())) return i;
        return null;
    }

    @Test
    void reshareRules() throws Exception {
        Session a = signUp(), b = signUp(), both = signUp(), onlyB = signUp();
        contacts(a, b); contacts(a, both); contacts(b, both); contacts(b, onlyB);   // onlyB is NOT A's contact

        UUID closed = post(a, false);
        UUID open = post(a, true);

        // SHARE-02: B sees whether each status may be reshared.
        JsonNode fb = feed(b);
        for (JsonNode i : fb) {
            if (i.get("id").asText().equals(closed.toString())) assertThat(i.get("allowShare").asBoolean()).isFalse();
            if (i.get("id").asText().equals(open.toString())) assertThat(i.get("allowShare").asBoolean()).isTrue();
        }
        postJson("/api/v1/status/" + closed + "/reshare", b, Map.of()).andExpect(status(403));
        postJson("/api/v1/status/" + open + "/reshare", a, Map.of()).andExpect(status(400));          // own status
        postJson("/api/v1/status/" + open + "/reshare", onlyB, Map.of()).andExpect(status(404));      // can't see it

        // SHARE-04: reshare; a second tap returns the same one.
        JsonNode r = data(postJson("/api/v1/status/" + open + "/reshare", b, Map.of()).andExpect(status(200)).andReturn());
        JsonNode again = data(postJson("/api/v1/status/" + open + "/reshare", b, Map.of()).andExpect(status(200)).andReturn());
        assertThat(again.get("id").asText()).isEqualTo(r.get("id").asText());
        assertThat(r.get("reshareOf").asText()).isEqualTo(open.toString());
        assertThat(r.get("originalAuthorId").asText()).isEqualTo(a.userId().toString());
        assertThat(r.get("ciphertext").asText()).isEqualTo(CT);                                       // the original's content, no copy
        JsonNode mine = data(getAs("/api/v1/status/mine", b).andReturn());
        assertThat(mine).anyMatch(x -> x.has("reshareOf") && x.get("reshareOf").asText().equals(open.toString()));

        // SHARE-05: a shared contact sees B's reshare with attribution; someone A never allowed doesn't.
        JsonNode fromB = itemBy(feed(both), b);
        assertThat(fromB).isNotNull();
        assertThat(fromB.get("originalAuthorId").asText()).isEqualTo(a.userId().toString());
        assertThat(fromB.get("ciphertext").asText()).isEqualTo(CT);
        assertThat(itemBy(feed(onlyB), b)).isNull();
        getAs("/api/v1/status/" + r.get("id").asText(), onlyB).andExpect(status(404));

        // SHARE-06: A switches sharing off → no new reshares, existing ones hidden.
        putJson("/api/v1/status/allow-share", a, Map.of("allowShare", false)).andExpect(status(200));
        assertThat(itemBy(feed(both), b)).isNull();
        postJson("/api/v1/status/" + open + "/reshare", both, Map.of()).andExpect(status(403));
        assertThat(data(getAs("/api/v1/status/mine", b).andReturn())).noneMatch(x -> x.hasNonNull("reshareOf"));
        putJson("/api/v1/status/allow-share", a, Map.of("allowShare", true)).andExpect(status(200));
        assertThat(itemBy(feed(both), b)).isNotNull();

        // SHARE-08: B removes the reshare; A's original stays.
        deleteAs("/api/v1/status/" + r.get("id").asText(), b).andExpect(status(200));
        assertThat(itemBy(feed(both), b)).isNull();
        assertThat(itemBy(feed(both), a)).isNotNull();

        // SHARE-07 (delete side): deleting the original removes every reshare of it.
        JsonNode r2 = data(postJson("/api/v1/status/" + open + "/reshare", both, Map.of()).andExpect(status(200)).andReturn());
        assertThat(itemBy(feed(b), both)).isNotNull();
        deleteAs("/api/v1/status/" + open, a).andExpect(status(200));
        assertThat(itemBy(feed(b), both)).isNull();
        getAs("/api/v1/status/" + r2.get("id").asText(), b).andExpect(status(404));
        assertThat(r2.get("expiresAt").asText()).isNotBlank();
    }

    @Test
    void reshareExpiresWithTheOriginal() throws Exception {
        Session a = signUp(), b = signUp();
        contacts(a, b);
        UUID open = post(a, true);
        JsonNode orig = itemBy(feed(b), a);
        JsonNode r = data(postJson("/api/v1/status/" + open + "/reshare", b, Map.of("audience", "SELECTED", "audienceUserIds", List.of(a.userId()))).andExpect(status(200)).andReturn());
        assertThat(r.get("expiresAt").asText()).isEqualTo(orig.get("expiresAt").asText());
    }
}
