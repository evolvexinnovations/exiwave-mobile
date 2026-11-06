package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** No two businesses share a name; customers find a business by its name, @handle or phone number. */
class BusinessNamesIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired com.exiwave.connect.business.BusinessAccountService businesses;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    private final Map<UUID, String> orgOf = new java.util.HashMap<>();

    /** One organization per owner (self-registration is capped); each call adds a business account to it. */
    private String[] shop(Session owner, String name) throws Exception {
        String orgId = orgOf.get(owner.userId());
        if (orgId == null) {
            orgId = data(postJson("/api/v1/connect/register", owner, Map.of("name", "Org " + UUID.randomUUID().toString().substring(0, 6),
                    "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
            orgOf.put(owner.userId(), orgId);
        }
        var res = postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", owner,
                Map.of("handle", "n" + UUID.randomUUID().toString().replace("-", "").substring(0, 10), "displayName", name)).andReturn().getResponse();
        return new String[]{orgId, String.valueOf(res.getStatus()), res.getContentAsString()};
    }

    private JsonNode body(String raw) throws Exception { return new com.fasterxml.jackson.databind.ObjectMapper().readTree(raw).get("data"); }

    @Test
    void namesAreUniqueIgnoringCaseSpacesAndPunctuation() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 5);
        Session a = signUp(), b = signUp();
        String[] first = shop(a, "Mehatha Silk Sarees " + tag);
        assertThat(first[1]).isEqualTo("200");
        for (String copy : new String[]{"mehatha silk sarees " + tag, "MEHATHA-SILK  SAREES " + tag.toUpperCase() + ".", "Mehatha.Silk.Sarees." + tag}) {
            String[] dup = shop(b, copy);
            assertThat(dup[1]).as(copy).isEqualTo("409");
            assertThat(dup[2]).as(copy).contains("already exists");
        }
        // a different name is fine; renaming it onto the taken name is refused; re-casing your own name is fine
        String[] other = shop(b, "Mehatha Silk Sarees Hyderabad " + tag);
        assertThat(other[1]).isEqualTo("200");
        String otherId = body(other[2]).get("id").asText();
        String path = "/api/v1/connect/orgs/" + other[0] + "/business-accounts/" + otherId;
        assertThat(patchJson(path, b, Map.of("displayName", "mehatha silk sarees " + tag)).andReturn().getResponse().getStatus()).isEqualTo(409);
        assertThat(patchJson(path, b, Map.of("displayName", "MEHATHA SILK SAREES HYDERABAD " + tag)).andReturn().getResponse().getStatus()).isEqualTo(200);
        // a name of only punctuation can't be checked, so it is refused
        assertThat(shop(b, "!!! ---")[1]).isEqualTo("400");
    }

    @Test
    void customersFindABusinessByNameHandleOrPhoneNumber() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session owner = signUp(), customer = signUp();
        String tag = UUID.randomUUID().toString().substring(0, 5);
        String[] s = shop(owner, "Lakshmi Textiles " + tag);
        JsonNode biz = body(s[2]);
        String digits = String.valueOf(6_000_000_000L + (long) (Math.random() * 3_999_999_999L));
        assertThat(patchJson("/api/v1/connect/orgs/" + s[0], owner, Map.of("profile", Map.of("contactPhone", "+91" + digits)))
                .andReturn().getResponse().getStatus()).isEqualTo(200);
        data(postJson("/api/v1/admin/business-accounts/" + biz.get("id").asText() + "/verify", platform, Map.of("verified", true)).andReturn());

        for (String q : new String[]{"lakshmi textiles " + tag, "@" + biz.get("handle").asText(), digits, "+91" + digits, "0" + digits,
                digits.substring(0, 5) + " " + digits.substring(5), digits.substring(2, 9)}) {
            JsonNode items = data(getAs("/api/v1/businesses?q=" + q, customer).andReturn()).get("items");
            assertThat(items).as(q).anySatisfy(i -> assertThat(i.get("id").asText()).isEqualTo(biz.get("id").asText()));
        }
        // a few digits never list everyone
        JsonNode few = data(getAs("/api/v1/businesses?q=" + digits.substring(0, 4), customer).andReturn()).get("items");
        assertThat(few).noneSatisfy(i -> assertThat(i.get("id").asText()).isEqualTo(biz.get("id").asText()));
    }

    @Test
    void oldDuplicatesKeepTheirNamesAndTheNameIsLockedAfterwards() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 5);
        Session a = signUp(), b = signUp(), c = signUp();
        String older = body(shop(a, "Old Twin A " + tag)[2]).get("id").asText();
        String newer = body(shop(b, "Old Twin B " + tag)[2]).get("id").asText();
        // as if both were made before names had to be unique
        jdbc.update("update business_account set display_name = ?, name_key = null where id in (?::uuid, ?::uuid)", "Old Twins " + tag, older, newer);
        jdbc.update("update business_account set created_at = created_at - interval '1 day' where id = ?::uuid", older);
        businesses.backfillNameKeys();
        String kOld = jdbc.queryForObject("select name_key from business_account where id = ?::uuid", String.class, older);
        String kNew = jdbc.queryForObject("select name_key from business_account where id = ?::uuid", String.class, newer);
        assertThat(kOld).isEqualTo("oldtwins" + tag);
        assertThat(kNew).isEqualTo("oldtwins" + tag + "~" + newer);
        assertThat(jdbc.queryForObject("select display_name from business_account where id = ?::uuid", String.class, newer)).isEqualTo("Old Twins " + tag);
        assertThat(shop(c, "old twins " + tag)[1]).isEqualTo("409");
    }
}
