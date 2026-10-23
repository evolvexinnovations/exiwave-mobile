package com.exiwave.calls;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class IceConfigTest {
    @Test
    void coturnRestCredentialIsDeterministicHmacSha1() {
        String a = CallService.turnCredential("secret", "1700000000:user");
        assertThat(a).hasSize(28).isEqualTo(CallService.turnCredential("secret", "1700000000:user"));
        assertThat(CallService.turnCredential("other", "1700000000:user")).isNotEqualTo(a);
    }
}
