package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Handles that would let a business pose as ExiWave or its staff are refused by the server, whatever the browser checked. */
class BusinessHandlesIT extends AbstractIT {
    @Test
    void reservedAndLookAlikeHandlesAreRefused() throws Exception {
        Session owner = signUp();
        JsonNode org = data(postJson("/api/v1/connect/register", owner, Map.of("name", "Handles " + UUID.randomUUID().toString().substring(0, 5),
                "industryCode", "RETAIL", "acceptTerms", true)).andReturn());
        String path = "/api/v1/connect/orgs/" + org.get("id").asText() + "/business-accounts";
        for (String h : List.of("exiwave", "exi", "admin", "administrator", "support", "help", "official", "connect", "system", "security",
                "verify", "verified", "team", "staff", "root", "exiwave_care", "exiwave-support", "ADMIN")) {
            var res = postJson(path, owner, Map.of("handle", h, "displayName", "Totally legit")).andReturn().getResponse();
            assertThat(res.getStatus()).as(h).isEqualTo(400);
            assertThat(res.getContentAsString()).as(h).contains("reserved");
        }
        var ok = postJson(path, owner, Map.of("handle", "silk" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Silk House")).andReturn().getResponse();
        assertThat(ok.getStatus()).isEqualTo(200);
    }
}
