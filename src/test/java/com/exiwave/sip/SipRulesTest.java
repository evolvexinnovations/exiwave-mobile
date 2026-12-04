package com.exiwave.sip;

import com.exiwave.common.error.ApiException;
import com.exiwave.sip.DetectionRules.ForwardSignals;
import com.exiwave.sip.DetectionRules.PastLogin;
import com.exiwave.sip.Sip.Classification;
import com.exiwave.sip.Sip.Risk;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Positive and negative cases for every EXI-SIP rule that doesn't need a database. */
class SipRulesTest {
    private static final Instant NOW = Instant.parse("2026-12-04T06:00:00Z");

    // ── country rule ─────────────────────────────────────────────────────────────────────────────────────
    @Test
    void countryRule() {
        assertThat(CountryGate.allowed(true, "ALL", List.of("IN"), "PK")).isTrue();
        assertThat(CountryGate.allowed(true, "ALLOW", List.of("IN", "AE"), "IN")).isTrue();
        assertThat(CountryGate.allowed(true, "ALLOW", List.of("IN", "AE"), "us")).isFalse();
        assertThat(CountryGate.allowed(true, "ALLOW", List.of("IN"), null)).isFalse();
        assertThat(CountryGate.allowed(true, "BLOCK", List.of("XX"), "XX")).isFalse();
        assertThat(CountryGate.allowed(true, "BLOCK", List.of("XX"), "IN")).isTrue();
        assertThat(CountryGate.allowed(true, "BLOCK", List.of("XX"), null)).isTrue();
        assertThat(CountryGate.allowed(false, "ALLOW", List.of(), "IN")).as("switched off = everyone").isTrue();
    }

    // ── forwarding risk ──────────────────────────────────────────────────────────────────────────────────
    private static ForwardSignals fwd(long circ, int hops, int reports, boolean url, String cls) {
        return new ForwardSignals(circ, circ, hops, reports, url, cls, 50, 500, 5000, 5);
    }

    @Test
    void forwardRiskLowForOrdinaryMessages() {
        var r = DetectionRules.forwardRisk(fwd(3, 1, 0, false, "VERIFIED"));
        assertThat(r.risk()).isEqualTo(Risk.LOW);
        assertThat(r.reasons()).isEmpty();
        assertThat(DetectionRules.recommendation(r.risk(), r.reasons())).isEmpty();
    }

    @Test
    void forwardRiskExplainsEachSignal() {
        assertThat(DetectionRules.forwardRisk(fwd(600, 1, 0, false, null)).risk()).isEqualTo(Risk.MEDIUM);
        assertThat(DetectionRules.forwardRisk(fwd(6000, 1, 0, false, null)).risk()).isEqualTo(Risk.HIGH);
        assertThat(DetectionRules.forwardRisk(fwd(60, 6, 0, false, null)).risk()).as("two weak signals").isEqualTo(Risk.MEDIUM);
        assertThat(DetectionRules.forwardRisk(fwd(1, 1, 1, false, null)).risk()).isEqualTo(Risk.MEDIUM);
        assertThat(DetectionRules.forwardRisk(fwd(1, 1, 3, false, null)).risk()).isEqualTo(Risk.HIGH);
        var link = DetectionRules.forwardRisk(fwd(1, 1, 0, true, null));
        assertThat(link.risk()).isEqualTo(Risk.HIGH);
        assertThat(Sip.Reason.codes(link.reasons())).contains("SUSPICIOUS_LINK");
        assertThat(DetectionRules.recommendation(link.risk(), link.reasons())).contains("Don't open the link");
        assertThat(DetectionRules.forwardRisk(fwd(1, 1, 3, true, null)).risk()).isEqualTo(Risk.CRITICAL);
        assertThat(DetectionRules.forwardRisk(fwd(1, 1, 0, false, "SUSPICIOUS")).risk()).isEqualTo(Risk.HIGH);
    }

    // ── sign-ins ─────────────────────────────────────────────────────────────────────────────────────────
    @Test
    void loginFromUsualCountryIsQuiet() {
        var past = List.of(new PastLogin("IN", NOW.minus(Duration.ofDays(2)), true));
        assertThat(DetectionRules.loginAnomaly("IN", NOW, false, past, 6, 0, 3).found()).isFalse();
        assertThat(DetectionRules.loginAnomaly("IN", NOW, true, List.of(), 6, 1, 3).found()).as("first ever sign-in").isFalse();
    }

    @Test
    void newCountryAndImpossibleTravel() {
        var past = List.of(new PastLogin("IN", NOW.minus(Duration.ofDays(3)), false));
        var nc = DetectionRules.loginAnomaly("AE", NOW, true, past, 6, 1, 3);
        assertThat(nc.risk()).isEqualTo(Risk.MEDIUM);
        assertThat(Sip.Reason.codes(nc.reasons())).isEqualTo("NEW_COUNTRY");
        var travel = DetectionRules.loginAnomaly("US", NOW, true, List.of(new PastLogin("IN", NOW.minus(Duration.ofHours(2)), false)), 6, 1, 3);
        assertThat(travel.risk()).isEqualTo(Risk.HIGH);
        assertThat(Sip.Reason.codes(travel.reasons())).contains("IMPOSSIBLE_TRAVEL");
        var sameDevice = DetectionRules.loginAnomaly("US", NOW, false, List.of(new PastLogin("IN", NOW.minus(Duration.ofHours(2)), true)), 6, 0, 3);
        assertThat(Sip.Reason.codes(sameDevice.reasons())).doesNotContain("IMPOSSIBLE_TRAVEL");
        var devices = DetectionRules.loginAnomaly("IN", NOW, true, List.of(new PastLogin("IN", NOW.minus(Duration.ofDays(1)), false)), 6, 4, 3);
        assertThat(Sip.Reason.codes(devices.reasons())).contains("MANY_NEW_DEVICES");
    }

    // ── spam, bulk forwarding, take-over ─────────────────────────────────────────────────────────────────
    @Test
    void spamOnlyForNewAccountsMessagingStrangers() {
        assertThat(DetectionRules.spam(2, 7, 40, 30).risk()).isEqualTo(Risk.HIGH);
        assertThat(DetectionRules.spam(2, 7, 95, 30).risk()).isEqualTo(Risk.CRITICAL);
        assertThat(DetectionRules.spam(30, 7, 400, 30).found()).as("established account").isFalse();
        assertThat(DetectionRules.spam(1, 7, 29, 30).found()).isFalse();
        assertThat(DetectionRules.scaled(30, "LOW")).isEqualTo(45);
        assertThat(DetectionRules.scaled(30, "HIGH")).isEqualTo(15);
        assertThat(DetectionRules.scaled(30, null)).isEqualTo(30);
    }

    @Test
    void bulkAndTakeover() {
        assertThat(DetectionRules.bulkForwarding(100, 100).found()).isFalse();
        assertThat(DetectionRules.bulkForwarding(101, 100).risk()).isEqualTo(Risk.MEDIUM);
        assertThat(DetectionRules.bulkForwarding(301, 100).risk()).isEqualTo(Risk.HIGH);
        assertThat(DetectionRules.takeover(true, 50, 50).risk()).isEqualTo(Risk.HIGH);
        assertThat(DetectionRules.takeover(false, 500, 50).found()).isFalse();
        assertThat(DetectionRules.takeover(true, 10, 50).found()).isFalse();
    }

    @Test
    void manyReports() {
        assertThat(DetectionRules.manyReports(2, 3).found()).isFalse();
        assertThat(DetectionRules.manyReports(3, 3).risk()).isEqualTo(Risk.HIGH);
        assertThat(DetectionRules.manyReports(9, 3).risk()).isEqualTo(Risk.CRITICAL);
    }

    @Test
    void impersonation() {
        assertThat(DetectionRules.impersonation("ExiWave Support", false).risk()).isEqualTo(Risk.HIGH);
        assertThat(DetectionRules.impersonation("SBI Customer Care", false).risk()).isEqualTo(Risk.HIGH);
        assertThat(DetectionRules.impersonation("SBI Customer Care", true).found()).as("verified business").isFalse();
        assertThat(DetectionRules.impersonation("Ravi Kumar", false).found()).isFalse();
        assertThat(DetectionRules.impersonation("Sbiraj", false).found()).as("whole words only").isFalse();
        assertThat(DetectionRules.impersonation("Customer care", false).found()).as("a lure word alone is fine").isFalse();
    }

    // ── trust classification and IDs ─────────────────────────────────────────────────────────────────────
    private static TrustRules.Signals sig(long age, int reporters, int high, int crit, int openHigh, int openCrit) {
        return new TrustRules.Signals(true, false, false, age, reporters, 0, high, crit, openHigh, openCrit, 0, false);
    }

    @Test
    void trustClassification() {
        assertThat(TrustRules.classify(sig(200, 0, 0, 0, 0, 0)).classification()).isEqualTo(Classification.TRUSTED);
        assertThat(TrustRules.classify(sig(10, 0, 0, 0, 0, 0)).classification()).isEqualTo(Classification.VERIFIED);
        assertThat(TrustRules.classify(sig(200, 2, 0, 0, 0, 0)).classification()).isEqualTo(Classification.UNDER_REVIEW);
        assertThat(TrustRules.classify(sig(200, 5, 0, 0, 0, 0)).classification()).isEqualTo(Classification.SUSPICIOUS);
        assertThat(TrustRules.classify(sig(200, 0, 0, 0, 0, 1)).classification()).isEqualTo(Classification.SUSPICIOUS);
        var unverified = TrustRules.classify(new TrustRules.Signals(true, false, false, 200, 0, 0, 0, 0, 0, 0, 0, true));
        assertThat(unverified.classification()).isEqualTo(Classification.UNVERIFIED);
        assertThat(Sip.Reason.codes(unverified.reasons())).contains("EMAIL_NOT_VERIFIED");
        assertThat(TrustRules.classify(sig(200, 0, 0, 0, 0, 0)).reasons()).isNotEmpty();
    }

    @Test
    void trustIdsAreValidUniqueAndCheckDigitCatchesTypos() {
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < 2000; i++) {
            String id = TrustIds.newId("IN");
            assertThat(id).startsWith("EXI-IND-");
            assertThat(TrustIds.valid(id)).isTrue();
            assertThat(seen.add(id)).isTrue();
        }
        String id = TrustIds.newId("AE");
        char last = id.charAt(id.length() - 1);
        String typo = id.substring(0, id.length() - 1) + (last == '0' ? '1' : '0');
        assertThat(TrustIds.valid(typo)).isFalse();
        assertThat(TrustIds.valid("EXI-IND-1234")).isFalse();
        assertThat(TrustIds.valid(null)).isFalse();
    }

    @Test
    void deviceTrust() {
        assertThat(TrustRules.device(new TrustRules.DeviceSignals(0, 3, true, 1, false, false)).level()).isEqualTo("RISKY");
        assertThat(TrustRules.device(new TrustRules.DeviceSignals(120, 3, false, 20, false, false)).level()).isEqualTo("TRUSTED");
        assertThat(TrustRules.device(new TrustRules.DeviceSignals(1, 3, false, 1, false, false)).level()).isEqualTo("NEW");
        assertThat(TrustRules.device(new TrustRules.DeviceSignals(1, 3, false, 1, true, true)).level()).isEqualTo("RISKY");
    }

    // ── unknown sender ───────────────────────────────────────────────────────────────────────────────────
    @Test
    void senderRisk() {
        assertThat(SipUserService.assess(true, 400, false, "TRUSTED", 0).level()).isEqualTo("LOW");
        assertThat(SipUserService.assess(false, 2, false, "VERIFIED", 0).level()).isEqualTo("MEDIUM");
        assertThat(SipUserService.assess(false, 400, false, "SUSPICIOUS", 0).level()).isEqualTo("HIGH");
        assertThat(SipUserService.assess(false, 400, false, null, 3).level()).isEqualTo("HIGH");
        assertThat(Sip.Reason.codes(SipUserService.assess(false, 400, true, null, 0).reasons())).contains("VERIFIED_BUSINESS");
    }

    // ── admin input checks ───────────────────────────────────────────────────────────────────────────────
    @Test
    void reasonsAndFilters() {
        assertThatThrownBy(() -> SipAdminService.reason("short")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> SipAdminService.reason(null)).isInstanceOf(ApiException.class);
        assertThat(SipAdminService.reason("  checking a spam report \n ")).isEqualTo("checking a spam report");
        assertThat(SipAdminService.reason("x".repeat(500))).hasSize(300);
        var f = SipAdminService.Filter.of(null, "in", "high", "spam");
        assertThat(f.days()).isEqualTo(7);
        assertThat(f.country()).isEqualTo("IN");
        assertThat(f.risk()).isEqualTo("HIGH");
        assertThat(f.kind()).isEqualTo("SPAM");
        assertThat(SipAdminService.Filter.of(9999, null, null, null).days()).isEqualTo(365);
        assertThatThrownBy(() -> SipAdminService.Filter.of(7, "IND", null, null)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> SipAdminService.Filter.of(7, null, null, "nope")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> SipAdminService.parseState("CLOSED")).isInstanceOf(ApiException.class);
        assertThat(SipAdminService.parseState("resolved")).isEqualTo("RESOLVED");
    }

    @Test
    void policyValidationKeepsOnlyKnownTypedSettings() {
        SipPolicies.Def countries = SipPolicies.DEFAULTS.stream().filter(d -> d.key().equals("signup_countries")).findFirst().orElseThrow();
        Map<String, Object> ok = SipPolicies.validate(countries, Map.of("mode", "block", "countries", List.of("xx", "XX", "pk"), "applyToExisting", true));
        assertThat(ok).containsEntry("mode", "BLOCK").containsEntry("countries", List.of("XX", "PK")).containsEntry("applyToExisting", true);
        assertThatThrownBy(() -> SipPolicies.validate(countries, Map.of("mode", "OBSERVE"))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> SipPolicies.validate(countries, Map.of("countries", List.of("India")))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> SipPolicies.validate(countries, Map.of("evil", 1))).isInstanceOf(ApiException.class);
        assertThat(SipPolicies.DEFAULTS).extracting(SipPolicies.Def::key).doesNotContain("privacy");
        SipPolicies.Def fw = SipPolicies.DEFAULTS.stream().filter(d -> d.key().equals("forwarding")).findFirst().orElseThrow();
        assertThatThrownBy(() -> SipPolicies.validate(fw, Map.of("maxChatsPerForward", -1))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> SipPolicies.validate(fw, Map.of("maxChatsPerForward", "5"))).isInstanceOf(ApiException.class);
        assertThat(SipPolicies.validate(fw, Map.of("maxChatsPerForward", 3, "mode", "observe"))).containsEntry("maxChatsPerForward", 3).containsEntry("mode", "OBSERVE");
    }

    // ── links and fingerprints ───────────────────────────────────────────────────────────────────────────
    @Test
    void urlNormalisation() {
        assertThat(UrlReputationService.normaliseUrl("HTTPS://WWW.Example.com:443/Login/?x=1#top")).isEqualTo("example.com/Login");
        assertThat(UrlReputationService.normaliseUrl("example.com/login")).isEqualTo("example.com/login");
        assertThat(UrlReputationService.normaliseHost("http://sub.Example.COM./a")).isEqualTo("sub.example.com");
        assertThat(UrlReputationService.normaliseHost("javascript:alert(1)")).isNull();
        assertThat(UrlReputationService.normaliseHost("ftp://example.com")).isNull();
        assertThat(UrlReputationService.normaliseHost("localhost")).isNull();
        assertThat(UrlReputationService.sha256("abc")).isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    @Test
    void fingerprintEpochWindow() {
        YearMonth cur = YearMonth.from(NOW.atZone(ZoneOffset.UTC));
        assertThat(ForwardIntelService.validEpoch(cur.toString(), NOW)).isTrue();
        assertThat(ForwardIntelService.validEpoch(cur.minusMonths(1).toString(), NOW)).isTrue();
        assertThat(ForwardIntelService.validEpoch(cur.minusMonths(2).toString(), NOW)).isFalse();
        assertThat(ForwardIntelService.validEpoch(cur.plusMonths(1).toString(), NOW)).isFalse();
    }

    @Test
    void ownerIsToldOnlyAboutTheirOwnSafety() {
        assertThat(DetectionService.tellOwner(Sip.DetectionKind.LOGIN_ANOMALY)).isTrue();
        assertThat(DetectionService.tellOwner(Sip.DetectionKind.ACCOUNT_TAKEOVER)).isTrue();
        assertThat(DetectionService.tellOwner(Sip.DetectionKind.SPAM)).as("never tip off a suspected spammer").isFalse();
        assertThat(DetectionService.tellOwner(Sip.DetectionKind.IMPERSONATION)).isFalse();
    }
}
