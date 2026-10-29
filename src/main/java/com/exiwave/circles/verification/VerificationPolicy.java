package com.exiwave.circles.verification;

import java.time.Instant;
import java.util.Locale;
import java.util.Set;

/**
 * Pure rules for community sectors and verification (no Spring, no database) so they are unit-tested.
 *
 * Sector = what a community is for. Verification = what ExiWave has actually checked, by whom, until
 * when. They never imply each other: choosing GOVERNMENT grants nothing; verifying a business does not
 * make it government-endorsed.
 */
public final class VerificationPolicy {
    private VerificationPolicy() {}

    public enum Sector {
        GOVERNMENT, JOBS, EDUCATION, BUSINESS;

        /** Official authorization exists only where a public body or institution can authorize it. */
        public boolean allowsOfficial() { return this == GOVERNMENT || this == EDUCATION; }

        public static Sector parse(String s) {
            if (s == null) return null;
            try { return Sector.valueOf(s.trim().toUpperCase(Locale.ROOT)); }
            catch (IllegalArgumentException e) { throw new IllegalArgumentException("Unknown sector."); }
        }
    }

    public enum Level {
        COMMUNITY_IDENTITY, ORGANIZATION_IDENTITY, OFFICIAL_AUTHORIZATION;
        public boolean atMost(Level other) { return ordinal() <= other.ordinal(); }
    }

    public enum Status { UNVERIFIED, PENDING, VERIFIED, REJECTED, SUSPENDED, REVOKED, EXPIRED }

    public enum RequestStatus {
        DRAFT, PENDING, NEEDS_INFO, APPROVED, REJECTED, WITHDRAWN;
        public boolean open() { return this == DRAFT || this == PENDING || this == NEEDS_INFO; }
    }

    public enum Role { VERIFICATION_REVIEWER, VERIFICATION_ADMIN }

    public static final Set<String> EVIDENCE_TYPES = Set.of("application/pdf", "image/jpeg", "image/png");
    public static final int MAX_EVIDENCE_FILES = 5;
    public static final int MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;

    /** Minimum number of supporting documents for each level. */
    public static int minEvidence(Level level) {
        return switch (level) {
            case COMMUNITY_IDENTITY -> 1;   // every tick is backed by at least one document
            case ORGANIZATION_IDENTITY -> 1;
            case OFFICIAL_AUTHORIZATION -> 2; // proof of the organization AND of the authorization
        };
    }

    /** Problems with a request before it can be submitted (empty = OK). Messages are safe to show. */
    public static java.util.List<String> submissionProblems(Sector sector, Level level, int evidenceCount, String contactEmail, String contactPhone) {
        java.util.List<String> out = new java.util.ArrayList<>();
        if (sector == null) out.add("Choose the community's sector first.");
        if (level == Level.OFFICIAL_AUTHORIZATION && sector != null && !sector.allowsOfficial())
            out.add("Official authorization is only available for government and education communities.");
        if (evidenceCount < minEvidence(level)) out.add("Add at least " + minEvidence(level) + " supporting document(s) for this level.");
        if (level != Level.COMMUNITY_IDENTITY && isBlank(contactEmail) && isBlank(contactPhone))
            out.add("Add an official contact email or phone number for the organization.");
        return out;
    }

    /** Can a reviewer with these roles approve at {@code granted} for a request that asked for {@code requested}? */
    public static boolean canApprove(Set<Role> roles, Sector sector, Level requested, Level granted) {
        if (roles.isEmpty()) return false;
        if (!granted.atMost(requested)) return false;               // never more than was asked for and evidenced
        if (granted == Level.OFFICIAL_AUTHORIZATION)
            return sector.allowsOfficial() && roles.contains(Role.VERIFICATION_ADMIN); // stronger evidence + senior reviewer
        return true;
    }

    /** The badge shows as verified only when ALL of these hold — never for pending, rejected, suspended, revoked or expired. */
    public static boolean activeBadge(String status, Instant expiresAt, boolean reviewNeeded, Instant now) {
        return "VERIFIED".equals(status) && !reviewNeeded && (expiresAt == null || expiresAt.isAfter(now));
    }

    /** What a viewer is told the status is (expiry is applied at read time, before the nightly job runs). */
    public static String effectiveStatus(String status, Instant expiresAt, Instant now) {
        if ("VERIFIED".equals(status) && expiresAt != null && !expiresAt.isAfter(now)) return Status.EXPIRED.name();
        return status;
    }

    /** One plain sentence on what was verified — and what was NOT implied. */
    public static String explanation(Sector sector, Level level) {
        if (level == null) return "This community has not been verified by ExiWave.";
        return switch (level) {
            case COMMUNITY_IDENTITY -> "ExiWave confirmed who runs this community. It is not an official or organizational account.";
            case ORGANIZATION_IDENTITY -> "ExiWave confirmed this community is run by the named organization. This is not a government endorsement, accreditation or licence.";
            case OFFICIAL_AUTHORIZATION -> sector == Sector.GOVERNMENT
                    ? "ExiWave confirmed this community is officially operated or authorized by the named government body."
                    : "ExiWave confirmed this community is officially operated or authorized by the named institution.";
        };
    }

    public static String levelLabel(Sector sector, Level level) {
        if (level == null) return null;
        return switch (level) {
            case COMMUNITY_IDENTITY -> "Identity Verified";
            case ORGANIZATION_IDENTITY -> switch (sector) {
                case GOVERNMENT -> "Identity Verified";
                case JOBS -> "Organization Verified";
                case EDUCATION -> "Institution Verified";
                case BUSINESS -> "Business Verified";
            };
            case OFFICIAL_AUTHORIZATION -> sector == Sector.GOVERNMENT ? "Official Government" : "Official Institution";
        };
    }

    /** Magic-byte check: the bytes must really be the declared PDF / JPEG / PNG. */
    public static boolean bytesMatchType(String contentType, byte[] data) {
        if (data == null || data.length < 8) return false;
        return switch (contentType) {
            case "application/pdf" -> data[0] == '%' && data[1] == 'P' && data[2] == 'D' && data[3] == 'F';
            case "image/jpeg" -> (data[0] & 0xFF) == 0xFF && (data[1] & 0xFF) == 0xD8 && (data[2] & 0xFF) == 0xFF;
            case "image/png" -> (data[0] & 0xFF) == 0x89 && data[1] == 'P' && data[2] == 'N' && data[3] == 'G';
            default -> false;
        };
    }

    private static boolean isBlank(String s) { return s == null || s.isBlank(); }
}
