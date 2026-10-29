package com.exiwave.connect.business;

import com.exiwave.common.error.ApiException;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.ConnectEnums.OrgRole;
import com.exiwave.connect.support.LinkPolicy;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class BusinessRulesTest {

    @Test
    void handlesAreNormalizedAndReservedNamesRefused() {
        assertThat(BusinessAccountService.normalizeHandle(" @Fashion.Hub ")).isEqualTo("fashion.hub");
        for (String bad : List.of("ab", "-shop", "shop hub", "shöp", "a".repeat(31), "support", "exiwave", "exiwave_store", ""))
            assertThatThrownBy(() -> BusinessAccountService.normalizeHandle(bad)).as(bad).isInstanceOf(ApiException.class);
    }

    @Test
    void domainsAreNormalizedAndPrivateNamesRefused() {
        assertThat(LinkPolicy.normalizeDomain("https://Shop.Example.COM/path?q=1")).isEqualTo("shop.example.com");
        assertThat(LinkPolicy.normalizeDomain("example.com.")).isEqualTo("example.com");
        assertThat(LinkPolicy.normalizeDomain("bücher.example")).isEqualTo("xn--bcher-kva.example");
        for (String bad : List.of("localhost", "10.0.0.1", "printer.local", "svc.internal", "nodot", "-bad.example", "a..b"))
            assertThatThrownBy(() -> LinkPolicy.normalizeDomain(bad)).as(bad).isInstanceOf(ApiException.class);
        assertThat(LinkPolicy.normalizeDomains(List.of("a.example", "A.example", " "))).containsExactly("a.example");
    }

    @Test
    void onlyHttpsLinksToAllowListedHostsPass() {
        List<String> allowed = List.of("shop.example");
        assertThat(LinkPolicy.requireAllowed("https://shop.example/p/1", allowed, "URL")).isEqualTo("https://shop.example/p/1");
        assertThat(LinkPolicy.requireAllowed("https://cdn.shop.example/i.png", allowed, "URL")).isEqualTo("https://cdn.shop.example/i.png");
        assertThat(LinkPolicy.requireAllowed("  ", allowed, "URL")).isNull();
        for (String bad : List.of("http://shop.example/", "javascript:alert(1)", "data:text/html,x", "intent://x#Intent;end", "https://shop.example.evil.com/",
                "https://evilshop.example/", "https://u:p@shop.example/", "https://shop.example:8443/", "https:///nohost", "ftp://shop.example/"))
            assertThatThrownBy(() -> LinkPolicy.requireAllowed(bad, allowed, "URL")).as(bad).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> LinkPolicy.requireAllowed("https://shop.example/", List.of(), "URL")).isInstanceOf(ApiException.class);
    }

    @Test
    void roleMatrixMatchesTheSecurityModel() {
        assertThat(Permission.of(OrgRole.ORG_OWNER)).containsExactlyInAnyOrderElementsOf(Permission.of(OrgRole.ORG_ADMIN));
        assertThat(Permission.of(OrgRole.BUILDER)).contains(Permission.WORKFLOW_EDIT).doesNotContain(Permission.WORKFLOW_PUBLISH);
        assertThat(Permission.of(OrgRole.PUBLISHER)).contains(Permission.WORKFLOW_PUBLISH).doesNotContain(Permission.WORKFLOW_EDIT, Permission.CONNECTOR_MANAGE);
        assertThat(Permission.of(OrgRole.INTEGRATION_ADMIN)).contains(Permission.CONNECTOR_MANAGE, Permission.APIKEY_MANAGE)
                .doesNotContain(Permission.WORKFLOW_PUBLISH, Permission.MEMBERS_MANAGE, Permission.ORG_MANAGE);
        assertThat(Permission.of(OrgRole.SUPPORT_AGENT)).contains(Permission.TASK_MANAGE).doesNotContain(Permission.EXECUTION_MANAGE, Permission.AUDIT_VIEW);
        assertThat(Permission.of(OrgRole.AUDITOR)).contains(Permission.AUDIT_VIEW).allMatch(p -> p.name().endsWith("_VIEW"));
        assertThat(Permission.of(OrgRole.VIEWER)).allMatch(p -> p.name().endsWith("_VIEW")).doesNotContain(Permission.AUDIT_VIEW);
        for (OrgRole r : OrgRole.values()) assertThat(Permission.of(r)).as(r.name()).contains(Permission.ORG_VIEW);
    }

    @Test
    void keyMaterialRoundTripsAndNeverPrintsSecrets() {
        AgentKeyMaterial k = AgentKeyMaterial.generate();
        AgentKeyMaterial back = AgentKeyMaterial.fromJson(k.toJson());
        assertThat(back.identityKey()).isEqualTo(k.identityKey());
        assertThat(back.signedPrekey()).isEqualTo(k.signedPrekey());
        assertThat(k.toString()).doesNotContain(java.util.Base64.getEncoder().encodeToString(k.ikBoxSecret()));
        AgentKeyMaterial rotated = k.withNewPrekey();
        assertThat(rotated.identityKey()).isEqualTo(k.identityKey());
        assertThat(rotated.signedPrekey()).isNotEqualTo(k.signedPrekey());
    }
}
