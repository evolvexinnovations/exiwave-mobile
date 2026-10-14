package com.exiwave.payments;

import com.exiwave.common.error.ApiException;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class UpiServiceTest {
    private final UpiService upi = new UpiService();

    @Test
    void parsesValidPayUri() {
        var r = upi.parse("upi://pay?pa=merchant@okaxis&pn=Corner%20Store&am=149.50&cu=INR&tn=Groceries");
        assertThat(r.payeeVpa()).isEqualTo("merchant@okaxis");
        assertThat(r.payeeName()).isEqualTo("Corner Store");
        assertThat(r.amount()).isEqualByComparingTo(new BigDecimal("149.50"));
        assertThat(r.amountFixed()).isTrue();
        assertThat(r.normalizedUri()).startsWith("upi://pay?pa=merchant%40okaxis");
    }

    @Test
    void rejectsMalformed() {
        assertThatThrownBy(() -> upi.parse("https://evil.example/pay?pa=x@y")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("upi://pay?pn=NoPayee")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=a@b&am=-5")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("upi://pay?pa=a@b&am=10&cu=USD")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> upi.parse("upi://collect?pa=a@b")).isInstanceOf(ApiException.class);
    }
}
