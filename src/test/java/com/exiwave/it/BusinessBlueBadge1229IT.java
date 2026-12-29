package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.verification.AccountVerificationService;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** 29 Dec (owner): a business ExiWave verified carries the blue badge in /verified-accounts, like a verified person. */
class BusinessBlueBadge1229IT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired AccountVerificationService verification;

    @Test
    void verifiedBusinessIsInTheBlueBadgeList() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session owner = signUp(), customer = signUp();
        String orgId = data(postJson("/api/v1/connect/register", owner, Map.of("name", "Org " + UUID.randomUUID().toString().substring(0, 6),
                "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
        JsonNode biz = data(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", owner,
                Map.of("handle", "b" + UUID.randomUUID().toString().replace("-", "").substring(0, 10), "displayName", "Blue Badge " + UUID.randomUUID().toString().substring(0, 5))).andReturn());
        String bizUser = biz.get("userId").asText();

        assertThat(ids(customer)).doesNotContain(bizUser);
        data(postJson("/api/v1/admin/business-accounts/" + biz.get("id").asText() + "/verify", platform, Map.of("verified", true)).andReturn());
        verification.verifiedIds(); // warm
        java.lang.reflect.Method inv = AccountVerificationService.class.getDeclaredMethod("invalidate");
        inv.setAccessible(true); inv.invoke(verification);
        assertThat(ids(customer)).contains(bizUser);

        data(postJson("/api/v1/admin/business-accounts/" + biz.get("id").asText() + "/verify", platform, Map.of("verified", false)).andReturn());
        inv.invoke(verification);
        assertThat(ids(customer)).doesNotContain(bizUser);
    }

    private String ids(Session s) throws Exception {
        return data(getAs("/api/v1/verified-accounts", s).andReturn()).get("ids").toString();
    }
}
