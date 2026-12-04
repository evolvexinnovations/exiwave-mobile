package com.exiwave.sip;

import com.exiwave.sip.Sip.Classification;
import com.exiwave.sip.Sip.Reason;

import java.util.ArrayList;
import java.util.List;

/**
 * Pure, explainable trust classification. Every outcome lists the reasons that produced it, in plain words, so a
 * person (and the account owner) can see why. RESTRICTED is never automatic: only a reviewer sets it.
 */
public final class TrustRules {
    private TrustRules() {}

    public record Signals(boolean phoneVerified, boolean passkey, boolean emailVerified, long accountAgeDays,
                          int distinctReporters30d, int blockedBy30d, int highDetections30d, int criticalDetections30d,
                          int openHighIncidents, int openCriticalIncidents, int confirmedIncidents90d, boolean requireEmail) {}

    public record Outcome(Classification classification, List<Reason> reasons) {}

    public static Outcome classify(Signals s) {
        List<Reason> r = new ArrayList<>();
        if (s.openCriticalIncidents() > 0) r.add(new Reason("OPEN_CRITICAL_INCIDENT", "A critical security incident about this account is open."));
        if (s.distinctReporters30d() >= 5) r.add(new Reason("MANY_REPORTS", s.distinctReporters30d() + " different people reported this account in 30 days."));
        if (s.criticalDetections30d() > 0) r.add(new Reason("CRITICAL_DETECTION", "A critical risk was detected in the last 30 days."));
        if (!r.isEmpty()) return new Outcome(Classification.SUSPICIOUS, r);

        if (s.openHighIncidents() > 0) r.add(new Reason("OPEN_INCIDENT", "A security incident about this account is being reviewed."));
        if (s.distinctReporters30d() >= 2) r.add(new Reason("SOME_REPORTS", s.distinctReporters30d() + " people reported this account in 30 days."));
        if (s.highDetections30d() >= 3) r.add(new Reason("REPEATED_DETECTIONS", s.highDetections30d() + " high-risk detections in 30 days."));
        if (!r.isEmpty()) return new Outcome(Classification.UNDER_REVIEW, r);

        boolean verified = s.phoneVerified() && (!s.requireEmail() || s.emailVerified());
        if (!verified) {
            if (!s.phoneVerified()) r.add(new Reason("PHONE_NOT_VERIFIED", "The phone number has not been verified."));
            if (s.requireEmail() && !s.emailVerified()) r.add(new Reason("EMAIL_NOT_VERIFIED", "The e-mail address has not been verified."));
            return new Outcome(Classification.UNVERIFIED, r);
        }
        r.add(new Reason("PHONE_VERIFIED", "Phone number verified by a one-time code."));
        if (s.passkey()) r.add(new Reason("PASSKEY", "Signs in with a passkey."));
        if (s.emailVerified()) r.add(new Reason("EMAIL_VERIFIED", "E-mail address verified."));
        boolean longStanding = s.accountAgeDays() >= 90;
        boolean clean = s.distinctReporters30d() == 0 && s.blockedBy30d() < 3 && s.highDetections30d() == 0 && s.confirmedIncidents90d() == 0;
        if (longStanding && clean) {
            r.add(new Reason("ESTABLISHED", "Account older than 90 days with no reports or security findings."));
            return new Outcome(Classification.TRUSTED, r);
        }
        if (!longStanding) r.add(new Reason("NEW_ACCOUNT", "Account is " + s.accountAgeDays() + " days old (Trusted after 90 days of normal use)."));
        return new Outcome(Classification.VERIFIED, r);
    }

    /** Device trust 0..100 with a level; reasons in plain words. */
    public record DeviceSignals(long ageDays, int newDeviceDays, boolean revoked, int signIns, boolean newCountryAtFirstSignIn, boolean otherDevicesRevokedSoonAfter) {}
    public record DeviceOutcome(int score, String level, List<Reason> reasons) {}

    public static DeviceOutcome device(DeviceSignals d) {
        List<Reason> r = new ArrayList<>();
        if (d.revoked()) return new DeviceOutcome(0, "RISKY", List.of(new Reason("REVOKED", "This device was signed out.")));
        int score = 50;
        if (d.ageDays() < Math.max(1, d.newDeviceDays())) { score -= 15; r.add(new Reason("NEW_DEVICE", "Added " + d.ageDays() + " days ago.")); }
        else { score += Math.min(30, (int) d.ageDays() / 3); r.add(new Reason("KNOWN_DEVICE", "In use for " + d.ageDays() + " days.")); }
        if (d.signIns() > 1) score += Math.min(10, d.signIns());
        if (d.newCountryAtFirstSignIn()) { score -= 25; r.add(new Reason("NEW_COUNTRY", "First signed in from a country this account hadn't used.")); }
        if (d.otherDevicesRevokedSoonAfter()) { score -= 20; r.add(new Reason("OTHERS_SIGNED_OUT", "Other devices were signed out soon after it was added.")); }
        score = Math.max(0, Math.min(100, score));
        String level = score >= 75 ? "TRUSTED" : score >= 45 ? "NORMAL" : d.ageDays() < Math.max(1, d.newDeviceDays()) && score >= 25 ? "NEW" : "RISKY";
        return new DeviceOutcome(score, level, r);
    }
}
