package com.exiwave.sip;

import com.exiwave.sip.Sip.Reason;
import com.exiwave.sip.Sip.Risk;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Pure, explainable detection rules (Phases 4–5). No database, no clock: every input is passed in, so each rule
 * has positive and negative tests. Each result says WHY in plain words — warnings without reasons are ignored by
 * people and impossible to appeal.
 */
public final class DetectionRules {
    private DetectionRules() {}

    public record Result(Risk risk, List<Reason> reasons) {
        public static Result none() { return new Result(Risk.LOW, List.of()); }
        public boolean found() { return !reasons.isEmpty(); }
    }

    // ── forwarding risk (what a recipient is told) ────────────────────────────────────────────────────────
    public record ForwardSignals(long circulation, long distinctForwarders, int maxHops, int reports, boolean urlFlagged,
                                 String senderClassification, int mediumAt, int highAt, int criticalAt, int manyTimesHops) {}

    public static Result forwardRisk(ForwardSignals s) {
        List<Reason> r = new ArrayList<>();
        Risk risk = Risk.LOW;
        if (s.circulation() >= s.criticalAt()) { risk = Risk.max(risk, Risk.HIGH); r.add(new Reason("CIRCULATION_VERY_HIGH", "Forwarded more than " + s.criticalAt() + " times on ExiWave.")); }
        else if (s.circulation() >= s.highAt()) { risk = Risk.max(risk, Risk.MEDIUM); r.add(new Reason("CIRCULATION_HIGH", "Forwarded more than " + s.highAt() + " times on ExiWave.")); }
        else if (s.circulation() >= s.mediumAt()) { r.add(new Reason("CIRCULATION_MEDIUM", "Forwarded many times on ExiWave.")); }
        if (s.maxHops() >= s.manyTimesHops()) r.add(new Reason("MANY_HOPS", "Passed through " + s.maxHops() + " or more people before reaching you."));
        if (s.reports() >= 3) { risk = Risk.max(risk, Risk.HIGH); r.add(new Reason("REPORTED", "Reported by " + s.reports() + " people as spam or a scam.")); }
        else if (s.reports() > 0) { risk = Risk.max(risk, Risk.MEDIUM); r.add(new Reason("REPORTED_ONCE", "Someone reported this message.")); }
        if (s.urlFlagged()) { risk = Risk.max(risk, Risk.HIGH); r.add(new Reason("SUSPICIOUS_LINK", "It contains a link on ExiWave's list of suspicious sites.")); }
        if (s.urlFlagged() && (s.reports() >= 3 || s.circulation() >= s.criticalAt())) risk = Risk.CRITICAL;
        String c = s.senderClassification() == null ? "" : s.senderClassification();
        if (c.equals("SUSPICIOUS") || c.equals("RESTRICTED")) { risk = Risk.max(risk, Risk.HIGH); r.add(new Reason("SENDER_FLAGGED", "The account that started it is under security review.")); }
        if (risk == Risk.LOW && r.size() >= 2) risk = Risk.MEDIUM;
        return new Result(risk, r);
    }

    /** Plain advice shown under a warning. */
    public static String recommendation(Risk risk, List<Reason> reasons) {
        boolean link = reasons.stream().anyMatch(x -> x.code().equals("SUSPICIOUS_LINK"));
        if (risk.atLeast(Risk.HIGH) && link) return "Don't open the link or share personal details, OTPs or payments.";
        if (risk.atLeast(Risk.HIGH)) return "Check this with a trusted source before believing or sharing it.";
        if (risk == Risk.MEDIUM) return "Think before you forward: check where it came from.";
        return "";
    }

    // ── login anomalies ──────────────────────────────────────────────────────────────────────────────────
    public record PastLogin(String country, Instant at, boolean sameDevice) {}

    public static Result loginAnomaly(String country, Instant at, boolean newDevice, List<PastLogin> past, int impossibleTravelHours, int newDevicesToday, int newDevicesPerDay) {
        List<Reason> r = new ArrayList<>();
        Risk risk = Risk.LOW;
        String cc = country == null ? null : country.toUpperCase(Locale.ROOT);
        if (cc != null && !past.isEmpty()) {
            boolean seen = past.stream().anyMatch(p -> cc.equalsIgnoreCase(p.country()));
            if (!seen && past.stream().anyMatch(p -> p.country() != null)) {
                risk = Risk.MEDIUM;
                r.add(new Reason("NEW_COUNTRY", "Signed in from " + cc + " for the first time."));
            }
            PastLogin last = past.stream().filter(p -> p.country() != null).max((a, b) -> a.at().compareTo(b.at())).orElse(null);
            if (last != null && !cc.equalsIgnoreCase(last.country()) && Duration.between(last.at(), at).toHours() < impossibleTravelHours && !last.sameDevice()) {
                risk = Risk.HIGH;
                r.add(new Reason("IMPOSSIBLE_TRAVEL", "Signed in from " + cc + " less than " + impossibleTravelHours + " hours after a sign-in from " + last.country().toUpperCase(Locale.ROOT) + "."));
            }
        }
        if (newDevice && newDevicesToday >= newDevicesPerDay) {
            risk = Risk.max(risk, Risk.HIGH);
            r.add(new Reason("MANY_NEW_DEVICES", newDevicesToday + " new devices signed in within 24 hours."));
        }
        return r.isEmpty() ? Result.none() : new Result(risk, r);
    }

    // ── spam: a new account messaging many strangers ────────────────────────────────────────────────────
    public static int scaled(int threshold, String sensitivity) {
        return switch (sensitivity == null ? "MEDIUM" : sensitivity.toUpperCase(Locale.ROOT)) {
            case "LOW" -> (int) Math.ceil(threshold * 1.5);
            case "HIGH" -> Math.max(1, threshold / 2);
            default -> threshold;
        };
    }

    public static Result spam(long accountAgeDays, int newAccountDays, int strangersLastHour, int threshold) {
        if (accountAgeDays >= newAccountDays || strangersLastHour < threshold) return Result.none();
        Risk risk = strangersLastHour >= threshold * 3 ? Risk.CRITICAL : Risk.HIGH;
        return new Result(risk, List.of(new Reason("NEW_ACCOUNT_MASS_MESSAGING",
                "Account " + accountAgeDays + " days old messaged " + strangersLastHour + " people who haven't saved it as a contact within an hour.")));
    }

    // ── bulk forwarding and take-over ───────────────────────────────────────────────────────────────────
    public static Result bulkForwarding(int forwardsLastHour, int limit) {
        if (forwardsLastHour <= limit) return Result.none();
        return new Result(forwardsLastHour > limit * 3 ? Risk.HIGH : Risk.MEDIUM,
                List.of(new Reason("BULK_FORWARDING", forwardsLastHour + " forwards in an hour (limit " + limit + ").")));
    }

    public static Result takeover(boolean newDeviceWithinHour, int forwardsLastHour, int threshold) {
        if (!newDeviceWithinHour || forwardsLastHour < threshold) return Result.none();
        return new Result(Risk.HIGH, List.of(new Reason("NEW_DEVICE_MASS_FORWARDING",
                "A device added less than an hour ago forwarded " + forwardsLastHour + " messages.")));
    }

    // ── many people reporting one account ───────────────────────────────────────────────────────────────
    public static Result manyReports(int distinctReporters7d, int needed) {
        if (distinctReporters7d < needed) return Result.none();
        return new Result(distinctReporters7d >= needed * 3 ? Risk.CRITICAL : Risk.HIGH,
                List.of(new Reason("MANY_REPORTS", distinctReporters7d + " different people reported this account in 7 days.")));
    }

    // ── impersonation of ExiWave staff, banks and helplines in a person's own name ─────────────────────
    private static final List<String> STAFF = List.of("exiwave", "exi wave", "evolve x", "evolvex");
    private static final List<String> LURES = List.of("support", "customer care", "helpline", "help desk", "official", "security team", "verification team", "kyc", "refund");
    private static final List<String> BANKS = List.of("sbi", "hdfc", "icici", "axis bank", "kotak", "paytm", "phonepe", "google pay", "rbi", "income tax", "police", "cyber crime");

    public static Result impersonation(String displayName, boolean verifiedBusiness) {
        if (verifiedBusiness || displayName == null) return Result.none();
        String n = " " + displayName.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9 ]", " ").replaceAll("\\s+", " ").trim() + " ";
        boolean staff = STAFF.stream().anyMatch(s -> n.contains(" " + s + " ") || n.contains(" " + s.replace(" ", "") + " "));
        boolean lure = LURES.stream().anyMatch(s -> n.contains(" " + s + " "));
        boolean bank = BANKS.stream().anyMatch(s -> n.contains(" " + s + " "));
        List<Reason> r = new ArrayList<>();
        if (staff) r.add(new Reason("CLAIMS_EXIWAVE", "A personal account named like ExiWave staff."));
        if (bank && lure) r.add(new Reason("CLAIMS_BANK_HELPLINE", "A personal account named like a bank or government helpline."));
        else if (lure && staff) r.add(new Reason("CLAIMS_SUPPORT", "Uses words such as 'support' or 'official'."));
        if (r.isEmpty()) return Result.none();
        return new Result(staff || bank ? Risk.HIGH : Risk.MEDIUM, r);
    }
}
