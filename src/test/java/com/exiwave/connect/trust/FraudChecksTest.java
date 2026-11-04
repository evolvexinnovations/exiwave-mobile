package com.exiwave.connect.trust;

import com.exiwave.common.crypto.Hashing;
import com.exiwave.connect.domain.ConnectEnums.Industry;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class FraudChecksTest {

    @Test
    void gstinFormatAndCheckCharacter() {
        assertThat(FraudChecks.validGstin("27AAPFU0939F1ZV")).isTrue();      // GSTN's published sample
        assertThat(FraudChecks.validGstin("27aapfu0939f1zv")).isTrue();
        assertThat(FraudChecks.validGstin("27AAPFU0939F1ZX")).isFalse();     // wrong check character
        assertThat(FraudChecks.validGstin("27AAPFU0939F1Z")).isFalse();
        assertThat(FraudChecks.validGstin("00AAPFU0939F1ZV")).isFalse();     // no such state
        assertThat(FraudChecks.registrationProblem("GSTIN", "27AAPFU0939F1ZV")).isEmpty();
        assertThat(FraudChecks.registrationProblem("GSTIN", "")).isPresent();
        assertThat(FraudChecks.registrationProblem("SHOP", "")).isEmpty();
        assertThat(FraudChecks.registrationProblem("CIN", "U72900TG2020PTC123456")).isEmpty();
        assertThat(FraudChecks.registrationProblem("CIN", "U72900")).isPresent();
        assertThat(FraudChecks.registrationProblem("UDYAM", "UDYAM-TS-02-0012345")).isEmpty();
        assertThat(FraudChecks.registrationProblem("LLPIN", "AAB-1234")).isEmpty();
    }

    @Test
    void impersonationAndLureWords() {
        assertThat(FraudChecks.nameChecks("HDFC Bank Support", "hdfc.help", "Quick Services LLP")).extracting(FraudChecks.Finding::code).contains("IMPERSONATION");
        assertThat(FraudChecks.nameChecks("HDFC Bank", "hdfcbank", "HDFC Bank Limited")).extracting(FraudChecks.Finding::code).doesNotContain("IMPERSONATION");
        assertThat(FraudChecks.nameChecks("Paytmcashback Offers", "offers", "Offers Pvt Ltd")).extracting(FraudChecks.Finding::code).contains("IMPERSONATION");
        assertThat(FraudChecks.nameChecks("Lucky Draw Prizes", "draws", "Draws LLP")).extracting(FraudChecks.Finding::code).contains("LURE_WORDS");
        assertThat(FraudChecks.nameChecks("Fashion Hub", "fashionhub", "Fashion Hub Retail Pvt Ltd")).isEmpty();
        // short brand words only match as whole words ("ola" must not hit "Granola")
        assertThat(FraudChecks.nameChecks("Granola Bakery", "granola", "Granola Bakery")).isEmpty();
    }

    @Test
    void links() {
        List<String> p = FraudChecks.linkProblems(List.of("Pay at https://bit.ly/x, http://shop.in/a and https://pay.evil.example/b. Or https://www.shop.in/c?u={{customer.name}}."),
                List.of("shop.in"));
        assertThat(p).hasSize(3);
        assertThat(String.join(" ", p)).contains("shorteners").contains("https").contains("pay.evil.example");
        assertThat(FraudChecks.linkProblems(List.of("Visit https://m.shop.in/deals today"), List.of("shop.in"))).isEmpty();
        assertThat(FraudChecks.within("evilshop.in", "shop.in")).isFalse();
        assertThat(FraudChecks.baseDomain("mail.acme.co.in")).isEqualTo("acme.co.in");
        assertThat(FraudChecks.baseDomain("shop.acme.com")).isEqualTo("acme.com");
    }

    @Test
    void scoringAndEncodingRoundTrip() {
        List<FraudChecks.Finding> fs = List.of(new FraudChecks.Finding("A", FraudChecks.Severity.HIGH, "x: with colon | and bar"),
                new FraudChecks.Finding("B", FraudChecks.Severity.LOW, "y"));
        assertThat(FraudChecks.score(fs)).isEqualTo(45);
        List<FraudChecks.Finding> back = FraudChecks.decode(FraudChecks.encode(fs));
        assertThat(back).hasSize(2);
        assertThat(back.get(0).severity()).isEqualTo(FraudChecks.Severity.HIGH);
        assertThat(back.get(0).message()).isEqualTo("x: with colon / and bar");
        assertThat(FraudChecks.minDocuments(Industry.BANKING)).isEqualTo(2);
        assertThat(FraudChecks.registrationTypes(Industry.GOVERNMENT)).containsExactly("GOVT");
    }

    @Test
    void razorpaySignaturesMatchTheDocumentedAlgorithm() {
        TrustProperties props = new TrustProperties(true, null, null, null, null, null, null, new TrustProperties.Razorpay("rzp_test", "secret", "whsec", null), null, null, null);
        RazorpayGateway g = new RazorpayGateway(props, new com.fasterxml.jackson.databind.ObjectMapper());
        String sig = Hashing.hmacSha256Hex("secret", "order_1|pay_1");
        assertThat(g.paymentSignatureValid("order_1", "pay_1", sig)).isTrue();
        assertThat(g.paymentSignatureValid("order_1", "pay_2", sig)).isFalse();
        assertThat(g.webhookSignatureValid("{\"a\":1}", Hashing.hmacSha256Hex("whsec", "{\"a\":1}"))).isTrue();
        assertThat(g.webhookSignatureValid("{\"a\":2}", Hashing.hmacSha256Hex("whsec", "{\"a\":1}"))).isFalse();
        assertThat(TrustGate.price(39900)).isEqualTo("₹399");
        assertThat(TrustGate.price(399000)).isEqualTo("₹3,990");
    }
}
