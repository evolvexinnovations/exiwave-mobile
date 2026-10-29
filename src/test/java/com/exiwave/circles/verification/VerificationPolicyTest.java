package com.exiwave.circles.verification;

import com.exiwave.circles.Circle;
import com.exiwave.circles.verification.VerificationPolicy.Level;
import com.exiwave.circles.verification.VerificationPolicy.Role;
import com.exiwave.circles.verification.VerificationPolicy.Sector;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class VerificationPolicyTest {
    private final Instant now = Instant.parse("2026-10-28T06:00:00Z");

    @Test
    void exactlyFourSectors_andOnlyGovernmentAndEducationAllowOfficial() {
        assertThat(Sector.values()).extracting(Enum::name).containsExactly("GOVERNMENT", "JOBS", "EDUCATION", "BUSINESS");
        assertThat(Sector.GOVERNMENT.allowsOfficial()).isTrue();
        assertThat(Sector.EDUCATION.allowsOfficial()).isTrue();
        assertThat(Sector.JOBS.allowsOfficial()).isFalse();
        assertThat(Sector.BUSINESS.allowsOfficial()).isFalse();
        assertThat(Sector.parse("jobs")).isEqualTo(Sector.JOBS);
        assertThatThrownBy(() -> Sector.parse("MILITARY")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void approvalRules() {
        Set<Role> reviewer = EnumSet.of(Role.VERIFICATION_REVIEWER), admin = EnumSet.of(Role.VERIFICATION_REVIEWER, Role.VERIFICATION_ADMIN);
        assertThat(VerificationPolicy.canApprove(Set.of(), Sector.JOBS, Level.COMMUNITY_IDENTITY, Level.COMMUNITY_IDENTITY)).isFalse();
        assertThat(VerificationPolicy.canApprove(reviewer, Sector.JOBS, Level.ORGANIZATION_IDENTITY, Level.ORGANIZATION_IDENTITY)).isTrue();
        assertThat(VerificationPolicy.canApprove(reviewer, Sector.JOBS, Level.ORGANIZATION_IDENTITY, Level.COMMUNITY_IDENTITY)).isTrue();   // downgrade OK
        assertThat(VerificationPolicy.canApprove(admin, Sector.JOBS, Level.COMMUNITY_IDENTITY, Level.ORGANIZATION_IDENTITY)).isFalse();     // never more than asked
        assertThat(VerificationPolicy.canApprove(reviewer, Sector.GOVERNMENT, Level.OFFICIAL_AUTHORIZATION, Level.OFFICIAL_AUTHORIZATION)).isFalse();
        assertThat(VerificationPolicy.canApprove(admin, Sector.GOVERNMENT, Level.OFFICIAL_AUTHORIZATION, Level.OFFICIAL_AUTHORIZATION)).isTrue();
        assertThat(VerificationPolicy.canApprove(admin, Sector.BUSINESS, Level.OFFICIAL_AUTHORIZATION, Level.OFFICIAL_AUTHORIZATION)).isFalse();
    }

    @Test
    void submissionRequirements() {
        assertThat(VerificationPolicy.submissionProblems(Sector.JOBS, Level.COMMUNITY_IDENTITY, 0, null, null)).hasSize(1);   // every tick needs a document
        assertThat(VerificationPolicy.submissionProblems(Sector.JOBS, Level.COMMUNITY_IDENTITY, 1, null, null)).isEmpty();
        assertThat(VerificationPolicy.submissionProblems(Sector.JOBS, Level.ORGANIZATION_IDENTITY, 0, "a@b.co", null)).hasSize(1);
        assertThat(VerificationPolicy.submissionProblems(Sector.JOBS, Level.ORGANIZATION_IDENTITY, 1, null, null)).hasSize(1); // contact needed
        assertThat(VerificationPolicy.submissionProblems(Sector.GOVERNMENT, Level.OFFICIAL_AUTHORIZATION, 1, "a@b.gov", null)).hasSize(1);
        assertThat(VerificationPolicy.submissionProblems(Sector.GOVERNMENT, Level.OFFICIAL_AUTHORIZATION, 2, "a@b.gov", null)).isEmpty();
        assertThat(VerificationPolicy.submissionProblems(Sector.JOBS, Level.OFFICIAL_AUTHORIZATION, 2, "a@b.co", null)).isNotEmpty();
        assertThat(VerificationPolicy.submissionProblems(null, Level.COMMUNITY_IDENTITY, 0, null, null)).isNotEmpty();
    }

    @Test
    void badgeIsActiveOnlyWhenVerifiedCurrentAndNotUnderReview() {
        assertThat(VerificationPolicy.activeBadge("VERIFIED", now.plusSeconds(60), false, now)).isTrue();
        assertThat(VerificationPolicy.activeBadge("VERIFIED", null, false, now)).isTrue();
        for (String s : new String[]{"UNVERIFIED", "PENDING", "REJECTED", "SUSPENDED", "REVOKED", "EXPIRED"})
            assertThat(VerificationPolicy.activeBadge(s, null, false, now)).as(s).isFalse();
        assertThat(VerificationPolicy.activeBadge("VERIFIED", now.minusSeconds(1), false, now)).isFalse();
        assertThat(VerificationPolicy.effectiveStatus("VERIFIED", now.minusSeconds(1), now)).isEqualTo("EXPIRED");
        assertThat(VerificationPolicy.activeBadge("VERIFIED", null, true, now)).isFalse();
    }

    @Test
    void labelsAndExplanationsNeverOverclaim() {
        assertThat(VerificationPolicy.levelLabel(Sector.GOVERNMENT, Level.ORGANIZATION_IDENTITY)).isEqualTo("Identity Verified");
        assertThat(VerificationPolicy.levelLabel(Sector.JOBS, Level.ORGANIZATION_IDENTITY)).isEqualTo("Organization Verified");
        assertThat(VerificationPolicy.levelLabel(Sector.EDUCATION, Level.ORGANIZATION_IDENTITY)).isEqualTo("Institution Verified");
        assertThat(VerificationPolicy.levelLabel(Sector.BUSINESS, Level.ORGANIZATION_IDENTITY)).isEqualTo("Business Verified");
        assertThat(VerificationPolicy.levelLabel(Sector.GOVERNMENT, Level.OFFICIAL_AUTHORIZATION)).isEqualTo("Official Government");
        assertThat(VerificationPolicy.explanation(Sector.BUSINESS, Level.ORGANIZATION_IDENTITY)).contains("not a government endorsement");
        assertThat(VerificationPolicy.explanation(Sector.JOBS, null)).contains("not been verified");
    }

    @Test
    void evidenceMagicBytes() {
        assertThat(VerificationPolicy.bytesMatchType("application/pdf", "%PDF-1.7 xxxx".getBytes())).isTrue();
        assertThat(VerificationPolicy.bytesMatchType("application/pdf", "<html>xxxxx".getBytes())).isFalse();
        assertThat(VerificationPolicy.bytesMatchType("image/jpeg", new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0, 0, 0, 0, 0})).isTrue();
        assertThat(VerificationPolicy.bytesMatchType("image/png", new byte[]{(byte) 0x89, 'P', 'N', 'G', 0, 0, 0, 0})).isTrue();
        assertThat(VerificationPolicy.bytesMatchType("image/gif", "GIF89a....".getBytes())).isFalse();
        assertThat(CommunityVerificationService.sanitizeFileName("../../etc/passwd", "application/pdf")).doesNotContain("/").endsWith(".pdf");
    }

    @Test
    void sectorChangeFlagsReview_neverGrants() {
        Circle c = new Circle("X", "OTHER", "", UUID.randomUUID(), now);
        c.setSector("JOBS", now);
        assertThat(c.getVerificationStatus()).isEqualTo("UNVERIFIED");
        c.grantVerification("ORGANIZATION_IDENTITY", "Acme", UUID.randomUUID(), now, now.plus(Duration.ofDays(365)));
        assertThat(c.setSector("BUSINESS", now)).isTrue();
        assertThat(c.isVerificationReviewNeeded()).isTrue();
        assertThat(VerificationPolicy.activeBadge(c.getVerificationStatus(), c.getVerificationExpiresAt(), c.isVerificationReviewNeeded(), now)).isFalse();
        assertThat(c.setSector("JOBS", now)).isFalse(); // back to the verified sector: review flag clears
        assertThat(c.isVerificationReviewNeeded()).isFalse();
        c.setVerificationStatus("REVOKED", now);
        assertThat(c.getVerificationLevel()).isNull();
        assertThat(c.getVerifiedOrgName()).isNull();
    }
}
