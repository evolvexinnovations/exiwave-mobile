package com.exiwave.common.crypto;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class HashingTest {

    @Test
    void sha256HexMatchesKnownVectors() {
        assertThat(Hashing.sha256Hex("")).isEqualTo("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assertThat(Hashing.sha256Hex("abc")).isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        // Lowercase 64-char hex, deterministic.
        assertThat(Hashing.sha256Hex("abc")).hasSize(64).matches("[0-9a-f]{64}");
        assertThat(Hashing.sha256Hex("abc")).isNotEqualTo(Hashing.sha256Hex("abd"));
    }

    @Test
    void hmacSha256HexMatchesRfcVector() {
        // Classic Wikipedia/RFC 4231-style vector.
        assertThat(Hashing.hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog"))
                .isEqualTo("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
        // The key must actually participate: a different key yields a different digest.
        assertThat(Hashing.hmacSha256Hex("other-key", "The quick brown fox jumps over the lazy dog"))
                .isNotEqualTo("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
        // And it is distinct from a plain SHA-256 of the message (proves init/doFinal ran, not a passthrough).
        assertThat(Hashing.hmacSha256Hex("key", "msg")).isNotEqualTo(Hashing.sha256Hex("msg"));
    }

    @Test
    void randomTokenIsUrlSafeAndRandom() {
        String a = Hashing.randomToken(16);
        String b = Hashing.randomToken(16);
        assertThat(a).hasSize(22).matches("[A-Za-z0-9_-]+");   // 16 bytes, base64url, no padding
        assertThat(a).doesNotContain("+", "/", "=");
        assertThat(a).isNotEqualTo(b);                          // nextBytes must actually fill the buffer
        assertThat(Hashing.randomToken(32)).hasSize(43);
    }

    @Test
    void randomDigitsHasExactLengthAndOnlyDigits() {
        String d = Hashing.randomDigits(6);
        assertThat(d).hasSize(6).containsOnlyDigits();
        assertThat(Hashing.randomDigits(0)).isEmpty();
        assertThat(Hashing.randomDigits(10)).hasSize(10).containsOnlyDigits();
    }

    @Test
    void constantTimeEqualsHandlesEqualDifferentAndNull() {
        assertThat(Hashing.constantTimeEquals("secret", "secret")).isTrue();
        assertThat(Hashing.constantTimeEquals("", "")).isTrue();
        assertThat(Hashing.constantTimeEquals("secret", "Secret")).isFalse();
        assertThat(Hashing.constantTimeEquals("secret", "secret2")).isFalse();
        assertThat(Hashing.constantTimeEquals(null, "x")).isFalse();
        assertThat(Hashing.constantTimeEquals("x", null)).isFalse();
        assertThat(Hashing.constantTimeEquals(null, null)).isFalse();
    }
}
