package com.exiwave.payments;

import com.exiwave.common.error.ApiException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class UpiServiceTest {
    private final UpiService upi = new UpiService();

    @Test
    void parsesValidPayUri() {
        var r = upi.parse("upi://pay?pa=merchant@okaxis&pn=Corner%20Store&am=149.50&cu=INR&tn=Groceries&tr=TXN123&mc=5411");
        assertThat(r.payeeVpa()).isEqualTo("merchant@okaxis");
        assertThat(r.payeeName()).isEqualTo("Corner Store");
        assertThat(r.amount()).isEqualTo("149.50");
        assertThat(r.amountFixed()).isTrue();
        assertThat(r.currency()).isEqualTo("INR");
        assertThat(r.transactionNote()).isEqualTo("Groceries");
        assertThat(r.transactionRef()).isEqualTo("TXN123");
        assertThat(r.merchantCode()).isEqualTo("5411");
        assertThat(r.normalizedUri()).startsWith("upi://pay?pa=merchant%40okaxis");
        assertThat(r.normalizedUri()).contains("am=149.50").contains("cu=INR").contains("tn=Groceries");
    }

    @Test
    void amountIsOptional() {
        var r = upi.parse("upi://pay?pa=cust@okhdfcbank");
        assertThat(r.amount()).isNull();
        assertThat(r.amountFixed()).isFalse();
        assertThat(r.currency()).isEqualTo("INR");           // defaulted when cu absent
        assertThat(r.payeeName()).isNull();                   // trunc(null) stays null
        assertThat(r.transactionNote()).isNull();
        assertThat(r.normalizedUri()).isEqualTo("upi://pay?pa=cust%40okhdfcbank");
    }

    @Test
    void blankAmountIsTreatedAsAbsent() {
        var r = upi.parse("upi://pay?pa=cust@okaxis&am=");
        assertThat(r.amount()).isNull();
        assertThat(r.amountFixed()).isFalse();
        assertThat(r.normalizedUri()).doesNotContain("am=");  // blank values are dropped from normalized form
    }

    @Test
    void schemeAndAuthorityAreCaseInsensitive() {
        var r = upi.parse("UPI://PAY?pa=cust@okaxis&cu=inr");
        assertThat(r.payeeVpa()).isEqualTo("cust@okaxis");
        assertThat(r.currency()).isEqualTo("INR");            // cu lower-cased input normalises to INR
    }

    @Test
    void acceptsAmountBoundaries() {
        assertThat(upi.parse("upi://pay?pa=cust@okaxis&am=0.01").amount()).isEqualTo("0.01");   // smallest positive
        assertThat(upi.parse("upi://pay?pa=cust@okaxis&am=9999999").amount()).isEqualTo("9999999"); // 7 integer digits
        assertThat(upi.parse("upi://pay?pa=cust@okaxis&am=1").amount()).isEqualTo("1");
    }

    @Test
    void truncatesOverlongFreeTextFields() {
        String longName = "N".repeat(150);
        var r = upi.parse("upi://pay?pa=cust@okaxis&pn=" + longName);
        assertThat(r.payeeName()).hasSize(100);               // trunc to 100
        String exactly100 = "N".repeat(100);
        assertThat(upi.parse("upi://pay?pa=cust@okaxis&pn=" + exactly100).payeeName()).hasSize(100); // boundary: unchanged
    }

    @Test
    void firstValueWinsForDuplicateKeys() {
        var r = upi.parse("upi://pay?pa=first@okaxis&pa=second@okaxis");
        assertThat(r.payeeVpa()).isEqualTo("first@okaxis");   // putIfAbsent keeps the first
    }

    @Test
    void rejectsWrongSchemeOrAuthority() {
        assertThatThrownBy(() -> upi.parse("https://evil.example/pay?pa=x@y")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("upi://collect?pa=a@b")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("pay?pa=a@b")).isInstanceOf(ApiException.class);      // no scheme
    }

    @Test
    void rejectsMissingOrInvalidPayee() {
        assertThatThrownBy(() -> upi.parse("upi://pay?pn=NoPayee")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=nodomain")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=@okaxis")).isInstanceOf(ApiException.class);
    }

    @Test
    void rejectsInvalidAmount() {
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=cust@okaxis&am=-5")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=cust@okaxis&am=0")).isInstanceOf(ApiException.class);      // signum <= 0
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=cust@okaxis&am=0.00")).isInstanceOf(ApiException.class);   // signum <= 0
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=cust@okaxis&am=1.234")).isInstanceOf(ApiException.class);  // >2 decimals
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=cust@okaxis&am=12345678")).isInstanceOf(ApiException.class); // 8 int digits
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=cust@okaxis&am=abc")).isInstanceOf(ApiException.class);
    }

    @Test
    void rejectsNonInrCurrency() {
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=cust@okaxis&am=10&cu=USD")).isInstanceOf(ApiException.class);
    }

    @Test
    void rejectsNullOrOverlongRaw() {
        assertThatThrownBy(() -> upi.parse(null)).isInstanceOf(ApiException.class);
        String prefix = "upi://pay?pa=cust@okaxis&tn=";
        String maxLen = prefix + "x".repeat(2048 - prefix.length());  // exactly 2048 → accepted (boundary)
        assertThat(maxLen).hasSize(2048);
        assertThat(upi.parse(maxLen).payeeVpa()).isEqualTo("cust@okaxis");
        assertThatThrownBy(() -> upi.parse(prefix + "x".repeat(2049 - prefix.length()))).isInstanceOf(ApiException.class); // 2049 → rejected
    }

    @Test
    void ignoresOrphanAndEmptyKeyQuerySegments() {
        // "&flag" has no '=' (i == -1) and "&=orphan" has '=' at index 0 (i == 0): both are skipped.
        var r = upi.parse("upi://pay?pa=cust@okaxis&flag&=orphan&cu=INR");
        assertThat(r.payeeVpa()).isEqualTo("cust@okaxis");
        assertThat(r.currency()).isEqualTo("INR");
    }

    @Test
    void rejectsPayUriWithNoQueryAtAll() {
        assertThatThrownBy(() -> upi.parse("upi://pay")).isInstanceOf(ApiException.class); // null rawQuery → no payee
    }
}
