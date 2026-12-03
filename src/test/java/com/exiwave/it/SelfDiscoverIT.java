package com.exiwave.it;

import com.exiwave.common.crypto.Hashing;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * TC-324: searching your own registered number. Discovery never lists you as a "match" (you can't add or invite
 * yourself) but now says which asked number is your own, so the phone shows "Me" instead of "Invite". Other people
 * are unchanged; an unregistered number is neither a match nor yours.
 */
class SelfDiscoverIT extends AbstractIT {

    private JsonNode discover(Session as, String... phones) throws Exception {
        List<String> digests = java.util.Arrays.stream(phones).map(Hashing::sha256Hex).toList();
        return data(postJson("/api/v1/contacts/discover", as, Map.of("digests", digests)).andExpect(status(200)).andReturn());
    }

    @Test
    void ownNumberIsReportedAsSelf_notAsAMatchOrUnknown() throws Exception {
        Session a = signUp(), b = signUp();
        String stranger = "+91" + (7000000000L + (long) (Math.random() * 999_999_999L));

        JsonNode r = discover(a, a.phone(), b.phone(), stranger);
        assertThat(r.get("selfDigest").asText()).isEqualTo(Hashing.sha256Hex(a.phone()));
        assertThat(r.get("matches")).hasSize(1);
        assertThat(r.get("matches").get(0).get("userId").asText()).isEqualTo(b.userId().toString());

        // Not asked about yourself → no self digest; someone else asking about you → you are a normal match.
        assertThat(discover(a, b.phone()).hasNonNull("selfDigest")).isFalse();
        JsonNode fromB = discover(b, a.phone());
        assertThat(fromB.hasNonNull("selfDigest")).isFalse();
        assertThat(fromB.get("matches").get(0).get("userId").asText()).isEqualTo(a.userId().toString());

        // An unregistered number: no match, not yours (Invite stays right for it).
        JsonNode none = discover(a, stranger);
        assertThat(none.get("matches")).isEmpty();
        assertThat(none.hasNonNull("selfDigest")).isFalse();
    }
}
