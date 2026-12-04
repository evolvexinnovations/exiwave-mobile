package com.exiwave.sip;

import java.util.List;
import java.util.Locale;

/** EXI-SIP vocabulary shared by every part of the platform. */
public final class Sip {
    private Sip() {}

    /** Products served by the platform. Every row and every policy carries one. */
    public enum Product {
        EXIWAVE, EXIMAIL, EXICONNECT;
        public static Product of(String s) {
            if (s == null || s.isBlank()) return EXIWAVE;
            try { return valueOf(s.trim().toUpperCase(Locale.ROOT)); } catch (IllegalArgumentException e) { return EXIWAVE; }
        }
    }

    /** Ordered from least to most severe. */
    public enum Risk {
        LOW, MEDIUM, HIGH, CRITICAL;
        public static Risk max(Risk a, Risk b) { return a.ordinal() >= b.ordinal() ? a : b; }
        public boolean atLeast(Risk other) { return ordinal() >= other.ordinal(); }
        public static Risk of(String s) {
            try { return s == null ? LOW : valueOf(s.trim().toUpperCase(Locale.ROOT)); } catch (IllegalArgumentException e) { return LOW; }
        }
    }

    /**
     * Trust classification. Being VERIFIED (identity checks passed) is not the same as TRUSTED (a history of normal
     * use): the brief asks that verification never be taken as proof of trustworthiness.
     */
    public enum Classification { VERIFIED, TRUSTED, UNVERIFIED, UNDER_REVIEW, SUSPICIOUS, RESTRICTED }

    public enum DetectionKind { SPAM, SCAM, PHISHING, IMPERSONATION, BULK_FORWARDING, ACCOUNT_TAKEOVER, LOGIN_ANOMALY, SUSPICIOUS_URL, FRAUD }

    public enum IncidentState { OPEN, INVESTIGATING, RESOLVED, DISMISSED }

    /** One explainable reason: a stable code (for filters and translations) and a plain sentence. */
    public record Reason(String code, String text) {
        public static String codes(List<Reason> rs) { return String.join("|", rs.stream().map(Reason::code).toList()); }
        public static String texts(List<Reason> rs) { return String.join(" ", rs.stream().map(Reason::text).toList()); }
    }
}
