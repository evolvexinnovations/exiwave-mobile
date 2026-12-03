package com.exiwave.circles;

import com.exiwave.common.error.ApiException;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** TC-247 permission matrix and input checks (pure). */
class CommunityRolesTest {
    private static CircleMember m(CircleMember.Role r) { return new CircleMember(UUID.randomUUID(), UUID.randomUUID(), r, "ACTIVE", Instant.EPOCH); }

    @Test
    void matrix() {
        var owner = m(CircleMember.Role.OWNER); var admin = m(CircleMember.Role.ADMIN);
        var mod = m(CircleMember.Role.MODERATOR); var member = m(CircleMember.Role.MEMBER);
        // create group / edit details = isAdmin
        assertThat(owner.isAdmin()).isTrue(); assertThat(admin.isAdmin()).isTrue();
        assertThat(mod.isAdmin()).isFalse(); assertThat(member.isAdmin()).isFalse();
        // announcements / member list = canModerate
        assertThat(mod.canModerate()).isTrue(); assertThat(member.canModerate()).isFalse();
        // who may act on whom
        assertThat(CircleService.mayManage(owner, admin)).isTrue();
        assertThat(CircleService.mayManage(admin, mod)).isTrue();
        assertThat(CircleService.mayManage(admin, admin)).isFalse();
        assertThat(CircleService.mayManage(admin, owner)).isFalse();
        assertThat(CircleService.mayManage(mod, member)).isTrue();
        assertThat(CircleService.mayManage(mod, mod)).isFalse();
        assertThat(CircleService.mayManage(member, member)).isFalse();
    }

    @Test
    void websiteAndImages() {
        assertThat(CircleService.cleanWebsite("exiwave.org")).isEqualTo("https://exiwave.org");
        assertThat(CircleService.cleanWebsite("http://a.example.com/x?y=1")).isEqualTo("http://a.example.com/x?y=1");
        assertThat(CircleService.cleanWebsite("  ")).isEqualTo("");
        assertThatThrownBy(() -> CircleService.cleanWebsite("javascript:alert(1)")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> CircleService.cleanWebsite("not a site")).isInstanceOf(ApiException.class);
        assertThat(CircleService.imageKind("cover")).isEqualTo("COVER");
        assertThatThrownBy(() -> CircleService.imageKind("banner")).isInstanceOf(ApiException.class);
        assertThat(CircleService.looksLike("image/jpeg", new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0 })).isTrue();
        assertThat(CircleService.looksLike("image/png", new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0, 0, 0, 0, 0, 0, 0 })).isFalse();
    }
}
