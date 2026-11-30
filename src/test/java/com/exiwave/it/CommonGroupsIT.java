package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unknown-sender card (tester row 72, 23 Nov): "Groups in common" runs real SQL against Postgres — only
 * groups BOTH people are currently in, never groups one of them left, never for yourself.
 */
class CommonGroupsIT extends AbstractIT {

    private List<String> common(Session as, Session other) throws Exception {
        JsonNode g = data(getAs("/api/v1/contacts/" + other.userId() + "/common-groups", as).andExpect(status(200)).andReturn()).get("groups");
        List<String> names = new ArrayList<>();
        g.forEach(n -> names.add(n.get("name").asText()));
        return names;
    }

    @Test
    void onlyGroupsBothAreStillIn() throws Exception {
        Session a = signUp(), b = signUp(), c = signUp();
        assertThat(common(a, b)).isEmpty();

        String shared = data(postJson("/api/v1/groups", a, Map.of("name", "Evolve X Innovations", "inviteUserIds", List.of(b.userId(), c.userId())))
                .andExpect(status(200)).andReturn()).get("id").asText();
        data(postJson("/api/v1/groups", a, Map.of("name", "Only A and C", "inviteUserIds", List.of(c.userId()))).andExpect(status(200)).andReturn());
        String left = data(postJson("/api/v1/groups", b, Map.of("name", "B left this", "inviteUserIds", List.of(a.userId())))
                .andExpect(status(200)).andReturn()).get("id").asText();

        assertThat(common(a, b)).containsExactlyInAnyOrder("Evolve X Innovations", "B left this");
        assertThat(common(b, a)).containsExactlyInAnyOrder("Evolve X Innovations", "B left this");   // symmetric
        assertThat(common(a, c)).containsExactlyInAnyOrder("Evolve X Innovations", "Only A and C");

        postJson("/api/v1/groups/" + left + "/leave", b).andExpect(status(200));
        assertThat(common(a, b)).containsExactly("Evolve X Innovations");

        assertThat(common(a, a)).isEmpty();                                   // yourself: nothing
        assertThat(common(signUp(), b)).isEmpty();                            // a stranger: "No common groups"
        assertThat(shared).isNotBlank();
    }
}
