package com.exiwave.it;

import com.exiwave.appadmin.FeatureSwitches;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 13 Dec (owner): a super-admin switch "Businesses in the app", OFF for now - businesses aren't revealed anywhere,
 * not even in the search bar. The server hides them, so old app versions can't find them either.
 */
class BusinessSwitchIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired JdbcTemplate jdbc;
    @Autowired FeatureSwitches features;

    @AfterEach void back() { jdbc.update("delete from app_feature_switch where key = 'BUSINESSES'"); forget(); }

    private void forget() {   // the switches are cached for 20 s; a save clears the cache, a direct SQL change doesn't
        org.springframework.test.util.ReflectionTestUtils.setField(features, "cachedAt", Instant.EPOCH);
    }

    @Test
    void offHidesBusinessesFromSearchProfilesShopsAndUsernames_onShowsThemAgain() throws Exception {
        Session sup = signUp(), owner = signUp(), customer = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        String tag = UUID.randomUUID().toString().substring(0, 6);
        String orgId = data(postJson("/api/v1/connect/register", owner, Map.of("name", "Org " + tag, "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
        String handle = "sw" + tag;
        JsonNode biz = data(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", owner, Map.of("handle", handle, "displayName", "Switch Sarees " + tag))
                .andExpect(status(200)).andReturn());
        data(postJson("/api/v1/admin/business-accounts/" + biz.get("id").asText() + "/verify", sup, Map.of("verified", true)).andReturn());

        // on (tests start with it on): found
        assertThat(data(getAs("/api/v1/businesses?q=Switch Sarees " + tag, customer).andReturn()).get("items")).hasSize(1);
        assertThat(data(getAs("/api/v1/app/features", customer).andExpect(status(200)).andReturn()).get("BUSINESSES").asBoolean()).isTrue();

        // a normal user can't change it; a super admin turns it off with a reason
        putJson("/api/v1/admin/app/switches/BUSINESSES", customer, Map.of("enabled", false, "message", "", "reason", "Not launched yet")).andExpect(status(403));
        putJson("/api/v1/admin/app/switches/BUSINESSES", sup, Map.of("enabled", false, "message", "", "reason", "Not launched yet")).andExpect(status(200));

        assertThat(data(getAs("/api/v1/app/features", customer).andReturn()).get("BUSINESSES").asBoolean()).isFalse();
        assertThat(data(getAs("/api/v1/businesses?q=Switch Sarees " + tag, customer).andExpect(status(200)).andReturn()).get("items")).isEmpty();
        assertThat(data(getAs("/api/v1/businesses?q=@" + handle, customer).andReturn()).get("items")).isEmpty();
        getAs("/api/v1/businesses/" + handle, customer).andExpect(status(404));
        getAs("/api/v1/businesses/" + handle + "/shop", customer).andExpect(status(404));
        // the console still lists it for its organization (setting businesses up keeps working)
        getAs("/api/v1/connect/orgs/" + orgId + "/business-accounts", owner).andExpect(status(200));
        JsonNode sw = data(getAs("/api/v1/admin/app/switches", sup).andReturn());
        assertThat(sw).anySatisfy(r -> { assertThat(r.get("key").asText()).isEqualTo("BUSINESSES"); assertThat(r.get("enabled").asBoolean()).isFalse(); assertThat(r.get("group").asText()).isEqualTo("Businesses"); });

        // on again: found again
        putJson("/api/v1/admin/app/switches/BUSINESSES", sup, Map.of("enabled", true, "message", "", "reason", "Launch businesses")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/businesses?q=Switch Sarees " + tag, customer).andReturn()).get("items")).hasSize(1);
        getAs("/api/v1/businesses/" + handle, customer).andExpect(status(200));
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'APP_ADMIN_SWITCH_SAVED' and target_id = 'BUSINESSES'", Integer.class)).isGreaterThanOrEqualTo(2);
    }

    @Test
    void productionDefaultIsOff_otherSwitchesDefaultOn() {
        var prod = new FeatureSwitches(jdbc, java.time.Clock.systemUTC(), false);
        assertThat(prod.isOn(FeatureSwitches.BUSINESSES)).isFalse();
        assertThat(prod.isOn("CALLS")).isTrue();
        assertThat(prod.states()).containsEntry("BUSINESSES", false).containsEntry("GROUP_CREATE", true);
        var listed = prod.list().stream().filter(v -> v.key().equals("BUSINESSES")).findFirst().orElseThrow();
        assertThat(listed.enabled()).isFalse();
        assertThat(listed.label()).isEqualTo("Businesses in the app");
    }
}
