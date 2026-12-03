package com.exiwave.circles;

import com.exiwave.common.error.ApiException;
import com.exiwave.messaging.scheduled.ScheduledRulesAccess;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;

import static com.exiwave.circles.CircleMember.Role.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 3 Dec: who may create groups in a circle; the shared website rule; when a message may be scheduled. */
class OwnerRules1203Test {
    @Test
    void groupCreationPolicyMatrix() {
        for (String p : new String[]{"ADMINS", "MODERATORS", "MEMBERS", null}) {
            assertThat(CircleMember.mayCreateGroups(OWNER, p)).isTrue();
            assertThat(CircleMember.mayCreateGroups(ADMIN, p)).isTrue();
        }
        assertThat(CircleMember.mayCreateGroups(MODERATOR, "ADMINS")).isFalse();
        assertThat(CircleMember.mayCreateGroups(MODERATOR, "MODERATORS")).isTrue();
        assertThat(CircleMember.mayCreateGroups(MODERATOR, "MEMBERS")).isTrue();
        assertThat(CircleMember.mayCreateGroups(MEMBER, "ADMINS")).isFalse();
        assertThat(CircleMember.mayCreateGroups(MEMBER, "MODERATORS")).isFalse();
        assertThat(CircleMember.mayCreateGroups(MEMBER, "MEMBERS")).isTrue();
        assertThat(CircleMember.mayCreateGroups(MEMBER, null)).isFalse();
        assertThat(CircleMember.mayCreateGroups(null, "MEMBERS")).isFalse();
    }

    @Test
    void websiteRuleIsForgivingButSafe() {
        for (String ok : new String[]{"https://example.com", "https://EXAMPLE.COM/", "https://www.ward12.gov.in/about?x=1", "https://example.com.", "https://sub-domain.example.co.uk:8443/a#b",
                "https://पुलिस.भारत", "https://xn--h2brj9c.xn--h2brj9c", "http://a-b.example.org"}) assertThat(CircleService.websiteOk(ok)).as(ok).isTrue();
        for (String bad : new String[]{"https://example", "https://exa mple.com", "javascript:alert(1)", "https://-bad.com", "https://.com", "ftp://example.com", "https://example.c"})
            assertThat(CircleService.websiteOk(bad)).as(bad).isFalse();
        assertThat(CircleService.cleanWebsite("example.com")).isEqualTo("https://example.com");
        assertThat(CircleService.cleanWebsite("  ")).isEqualTo("");
        assertThatThrownBy(() -> CircleService.cleanWebsite("not a site")).isInstanceOf(ApiException.class);
    }

    @Test
    void scheduleWindow() {
        Instant now = Instant.parse("2026-12-03T10:00:00Z");
        ScheduledRulesAccess.checkWhen(now.plus(Duration.ofMinutes(1)), now);
        ScheduledRulesAccess.checkWhen(now.plus(Duration.ofDays(30)), now);
        assertThatThrownBy(() -> ScheduledRulesAccess.checkWhen(now.plusSeconds(59), now)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> ScheduledRulesAccess.checkWhen(now.plus(Duration.ofDays(30)).plusSeconds(1), now)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> ScheduledRulesAccess.checkWhen(now.minusSeconds(5), now)).isInstanceOf(ApiException.class);
    }
}
