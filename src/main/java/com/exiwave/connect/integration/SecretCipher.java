package com.exiwave.connect.integration;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.connect.ConnectProperties;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * AES-256-GCM envelope for connector credentials and webhook secrets ({@code v1:<base64(iv|ct|tag)>}).
 * The key comes from {@code exiwave.connect.secret-key} (Secrets Manager in production). Without a key,
 * storing a credential fails loudly rather than silently persisting plaintext.
 */
@Component
public class SecretCipher {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final SecretKeySpec key;

    public SecretCipher(ConnectProperties props) {
        byte[] raw = props.secretKey() == null || props.secretKey().isBlank() ? null : Base64.getDecoder().decode(props.secretKey().trim());
        if (raw != null && raw.length != 32) throw new IllegalStateException("exiwave.connect.secret-key must decode to 32 bytes");
        this.key = raw == null ? null : new SecretKeySpec(raw, "AES");
    }

    public boolean available() { return key != null; }

    public String encrypt(String plaintext) {
        if (plaintext == null) return null;
        requireKey();
        try {
            byte[] iv = new byte[12];
            RANDOM.nextBytes(iv);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
            byte[] ct = c.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            return "v1:" + Base64.getEncoder().encodeToString(ByteBuffer.allocate(iv.length + ct.length).put(iv).put(ct).array());
        } catch (Exception e) {
            throw new IllegalStateException("encryption failed", e);
        }
    }

    public String decrypt(String envelope) {
        if (envelope == null) return null;
        requireKey();
        if (!envelope.startsWith("v1:")) throw new IllegalStateException("unknown secret envelope");
        try {
            byte[] all = Base64.getDecoder().decode(envelope.substring(3));
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, all, 0, 12));
            return new String(c.doFinal(all, 12, all.length - 12), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException("decryption failed", e);
        }
    }

    /** Same AES-256-GCM scheme for binary data (e.g. a photo): iv(12) | ciphertext | tag(16). */
    public byte[] encryptBytes(byte[] plain) {
        requireKey();
        try {
            byte[] iv = new byte[12];
            RANDOM.nextBytes(iv);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
            byte[] ct = c.doFinal(plain);
            return ByteBuffer.allocate(iv.length + ct.length).put(iv).put(ct).array();
        } catch (Exception e) {
            throw new IllegalStateException("encryption failed", e);
        }
    }

    public byte[] decryptBytes(byte[] all) {
        requireKey();
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, all, 0, 12));
            return c.doFinal(all, 12, all.length - 12);
        } catch (Exception e) {
            throw new IllegalStateException("decryption failed", e);
        }
    }

    private void requireKey() {
        if (key == null) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE,
                "Credential storage is not configured on this server (EXIWAVE_CONNECT_SECRET_KEY).");
    }
}
