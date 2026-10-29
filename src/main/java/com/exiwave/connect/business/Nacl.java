package com.exiwave.connect.business;

import org.bouncycastle.crypto.engines.XSalsa20Engine;
import org.bouncycastle.crypto.macs.Poly1305;
import org.bouncycastle.crypto.params.KeyParameter;
import org.bouncycastle.crypto.params.ParametersWithIV;
import org.bouncycastle.math.ec.rfc7748.X25519;
import org.bouncycastle.math.ec.rfc8032.Ed25519;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Arrays;

/**
 * The exact NaCl primitives the ExiWave mobile client uses through tweetnacl, implemented on BouncyCastle:
 * X25519 {@code scalarMult}, Ed25519 detached signatures and {@code secretbox} (XSalsa20-Poly1305, output =
 * 16-byte tag || ciphertext). Byte compatibility is pinned by {@code nacl-vectors.json} generated with tweetnacl.
 */
public final class Nacl {
    public static final int KEY = 32, NONCE = 24, TAG = 16;
    private static final SecureRandom RANDOM = new SecureRandom();

    private Nacl() {}

    public static byte[] random(int n) { byte[] b = new byte[n]; RANDOM.nextBytes(b); return b; }

    /** X25519 public key for a 32-byte secret (tweetnacl {@code box.keyPair.fromSecretKey}). */
    public static byte[] boxPublic(byte[] secret) {
        require(secret, KEY, "secret key");
        byte[] pub = new byte[X25519.POINT_SIZE];
        X25519.scalarMultBase(secret, 0, pub, 0);
        return pub;
    }

    /** X25519(secret, public) — tweetnacl {@code scalarMult}; no all-zero check, matching the client. */
    public static byte[] scalarMult(byte[] secret, byte[] pub) {
        require(secret, KEY, "secret key");
        require(pub, KEY, "public key");
        byte[] out = new byte[X25519.POINT_SIZE];
        X25519.scalarMult(secret, 0, pub, 0, out, 0);
        return out;
    }

    /** Ed25519 public key for a 32-byte seed (tweetnacl {@code sign.keyPair.fromSeed}). */
    public static byte[] signPublic(byte[] seed) {
        require(seed, Ed25519.SECRET_KEY_SIZE, "seed");
        byte[] pub = new byte[Ed25519.PUBLIC_KEY_SIZE];
        Ed25519.generatePublicKey(seed, 0, pub, 0);
        return pub;
    }

    public static byte[] signDetached(byte[] message, byte[] seed) {
        byte[] sig = new byte[Ed25519.SIGNATURE_SIZE];
        Ed25519.sign(seed, 0, message, 0, message.length, sig, 0);
        return sig;
    }

    public static boolean verifyDetached(byte[] message, byte[] signature, byte[] pub) {
        if (signature == null || signature.length != Ed25519.SIGNATURE_SIZE || pub == null || pub.length != Ed25519.PUBLIC_KEY_SIZE) return false;
        try {
            return Ed25519.verify(signature, 0, pub, 0, message, 0, message.length);
        } catch (RuntimeException e) {
            return false;
        }
    }

    public static byte[] sha512(byte[]... parts) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-512");
            for (byte[] p : parts) md.update(p);
            return md.digest();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** tweetnacl {@code secretbox}: returns tag(16) || ciphertext. */
    public static byte[] secretbox(byte[] message, byte[] nonce, byte[] key) {
        require(nonce, NONCE, "nonce");
        require(key, KEY, "key");
        byte[] stream = xsalsa(new byte[KEY + message.length], nonce, key, message);
        byte[] c = Arrays.copyOfRange(stream, KEY, stream.length);
        byte[] tag = poly1305(Arrays.copyOf(stream, KEY), c);
        byte[] out = new byte[TAG + c.length];
        System.arraycopy(tag, 0, out, 0, TAG);
        System.arraycopy(c, 0, out, TAG, c.length);
        Arrays.fill(stream, (byte) 0);
        return out;
    }

    /** tweetnacl {@code secretbox.open}: plaintext, or null when the box is malformed or forged. */
    public static byte[] secretboxOpen(byte[] box, byte[] nonce, byte[] key) {
        if (box == null || box.length < TAG || nonce == null || nonce.length != NONCE || key == null || key.length != KEY) return null;
        byte[] c = Arrays.copyOfRange(box, TAG, box.length);
        byte[] polyKey = xsalsa(new byte[KEY], nonce, key, null);
        byte[] expected = poly1305(polyKey, c);
        if (!MessageDigest.isEqual(expected, Arrays.copyOf(box, TAG))) return null;
        byte[] stream = xsalsa(new byte[KEY + c.length], nonce, key, c);
        return Arrays.copyOfRange(stream, KEY, stream.length);
    }

    /** XSalsa20 over (32 zero bytes || payload); the first 32 output bytes are the Poly1305 one-time key. */
    private static byte[] xsalsa(byte[] buf, byte[] nonce, byte[] key, byte[] payload) {
        if (payload != null) System.arraycopy(payload, 0, buf, KEY, payload.length);
        XSalsa20Engine engine = new XSalsa20Engine();
        engine.init(true, new ParametersWithIV(new KeyParameter(key), nonce));
        byte[] out = new byte[buf.length];
        engine.processBytes(buf, 0, buf.length, out, 0);
        return out;
    }

    private static byte[] poly1305(byte[] key, byte[] data) {
        Poly1305 mac = new Poly1305();
        mac.init(new KeyParameter(key));
        mac.update(data, 0, data.length);
        byte[] tag = new byte[TAG];
        mac.doFinal(tag, 0);
        return tag;
    }

    private static void require(byte[] b, int len, String what) {
        if (b == null || b.length != len) throw new IllegalArgumentException(what + " must be " + len + " bytes");
    }
}
