package com.exiwave.connect;

import com.exiwave.connect.integration.OutboundHttp;
import com.exiwave.connect.integration.SecretCipher;
import org.junit.jupiter.api.Test;

import java.util.Base64;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class IntegrationSecurityTest {
    static ConnectProperties props(boolean privateOk, boolean http) {
        return new ConnectProperties(Base64.getEncoder().encodeToString(new byte[32]), List.of(), privateOk, http, null, null, null);
    }

    @Test void ssrfGuardBlocksInternalDestinations() {
        OutboundHttp h = new OutboundHttp(props(false, false));
        for (String url : List.of("http://example.com", "https://127.0.0.1/", "https://localhost/x", "https://169.254.169.254/latest/meta-data/",
                "https://10.0.0.5/", "https://192.168.1.1/", "https://172.16.0.1/", "https://[::1]/", "https://100.64.0.1/", "https://0.0.0.0/",
                "file:///etc/passwd", "gopher://x", "https://user:pw@example.com/", "https://example.com:22/", "https://metadata.google.internal/",
                "https://[::ffff:127.0.0.1]/", "https://[fd00::1]/"))
            assertThatThrownBy(() -> h.validate(url)).as(url).isInstanceOf(OutboundHttp.BlockedException.class);
        assertThat(h.send(new OutboundHttp.Request("GET", "https://169.254.169.254/", null, null)).outcome()).isEqualTo("BLOCKED");
    }

    @Test void devModeAllowsLocalTesting() throws Exception {
        assertThat(new OutboundHttp(props(true, true)).validate("http://127.0.0.1:8080/x")).isNotNull();
    }

    @Test void secretsAreEncryptedWithFreshIvs() {
        SecretCipher c = new SecretCipher(props(false, false));
        String a = c.encrypt("token-123"), b = c.encrypt("token-123");
        assertThat(a).startsWith("v1:").isNotEqualTo(b).doesNotContain("token-123");
        assertThat(c.decrypt(a)).isEqualTo("token-123");
        String tampered = a.substring(0, a.length() - 4) + (a.endsWith("AAAA") ? "BBBB" : "AAAA");
        assertThatThrownBy(() -> c.decrypt(tampered)).isInstanceOf(IllegalStateException.class);
    }

    @Test void missingKeyRefusesToStoreSecrets() {
        SecretCipher c = new SecretCipher(new ConnectProperties("", List.of(), false, false, null, null, null));
        assertThat(c.available()).isFalse();
        assertThatThrownBy(() -> c.encrypt("x")).hasMessageContaining("not configured");
    }
}
