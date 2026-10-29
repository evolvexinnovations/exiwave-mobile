package com.exiwave.connect.business;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.function.IntFunction;
import java.util.regex.Pattern;

/**
 * Server side of the mobile client's message encryption ({@code exiwave-mobile/src/core/crypto/e2ee.ts}):
 * X3DH key agreement (DH1..DH3, optional DH4 one-time prekey) → SHA-512(0xFF*32 || DHs)[0..32] → secretbox.
 * A sealed message is base64(JSON {v, ik, ek, otk, kv, n, c}). Used only by the hosted business agent device.
 */
public final class X3dh {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Base64.Encoder B64 = Base64.getEncoder();
    private static final Base64.Decoder D64 = Base64.getDecoder();
    private static final Pattern B64_TOKEN = Pattern.compile("[A-Za-z0-9+/=]{1,200}");
    private static final byte[] KDF_PREFIX = filled(32, (byte) 0xff);

    private X3dh() {}

    /** Private keys of one agent identity. {@code spkSecretByVersion} lets messages sealed to a previous signed prekey still open. */
    public record ReceiverKeys(byte[] ikBoxSecret, IntFunction<byte[]> spkSecretByVersion) {}

    /** The agent's own long-term identity, as needed to send. */
    public record SenderIdentity(byte[] ikBoxSecret, byte[] ikBoxPublic) {}

    /** A recipient device's published bundle, parsed from the server's string fields. */
    public record Bundle(String deviceId, byte[] ikBox, byte[] ikSign, byte[] spkPub, byte[] spkSig, int keyVersion, String otkId, byte[] otkPub) {
        public static Bundle parse(String deviceId, String identityKey, String signedPrekey, String oneTimePrekey, int keyVersion) {
            String[] ik = split2(identityKey, "identity key");
            String[] spk = split2(signedPrekey, "signed prekey");
            String otkId = null;
            byte[] otkPub = null;
            if (oneTimePrekey != null && !oneTimePrekey.isBlank()) {
                int dot = oneTimePrekey.indexOf('.');
                if (dot <= 0) throw new IllegalArgumentException("malformed one-time prekey");
                otkId = oneTimePrekey.substring(0, dot);
                otkPub = D64.decode(oneTimePrekey.substring(dot + 1));
            }
            return new Bundle(deviceId, D64.decode(ik[0]), D64.decode(ik[1]), D64.decode(spk[0]), D64.decode(spk[1]), keyVersion, otkId, otkPub);
        }
    }

    // ------------------------------------------------------------------ wire format helpers

    public static String identityKey(byte[] boxPublic, byte[] signPublic) { return B64.encodeToString(boxPublic) + "." + B64.encodeToString(signPublic); }

    public static String signedPrekey(byte[] spkPublic, byte[] signature) { return B64.encodeToString(spkPublic) + "." + B64.encodeToString(signature); }

    // ------------------------------------------------------------------ seal / open

    public static String seal(SenderIdentity me, Bundle to, String plaintext) {
        return seal(me, to, plaintext, Nacl.random(Nacl.KEY), Nacl.random(Nacl.NONCE));
    }

    /** Deterministic variant (fixed ephemeral secret and nonce) for interoperability tests. */
    static String seal(SenderIdentity me, Bundle to, String plaintext, byte[] ephSecret, byte[] nonce) {
        if (!Nacl.verifyDetached(to.spkPub(), to.spkSig(), to.ikSign())) throw new IllegalArgumentException("signed prekey signature does not verify");
        byte[] ephPub = Nacl.boxPublic(ephSecret);
        List<byte[]> dhs = new ArrayList<>(4);
        dhs.add(Nacl.scalarMult(me.ikBoxSecret(), to.spkPub()));
        dhs.add(Nacl.scalarMult(ephSecret, to.ikBox()));
        dhs.add(Nacl.scalarMult(ephSecret, to.spkPub()));
        if (to.otkPub() != null) dhs.add(Nacl.scalarMult(ephSecret, to.otkPub()));
        byte[] key = kdf(dhs);
        byte[] box = Nacl.secretbox(plaintext.getBytes(StandardCharsets.UTF_8), nonce, key);
        Arrays.fill(key, (byte) 0);
        if (to.otkId() != null && !B64_TOKEN.matcher(to.otkId()).matches()) throw new IllegalArgumentException("malformed one-time prekey id");
        // Same field order as the client's JSON.stringify({...header, n, c}).
        String json = "{\"v\":1,\"ik\":\"" + B64.encodeToString(me.ikBoxPublic()) + "\",\"ek\":\"" + B64.encodeToString(ephPub)
                + "\",\"otk\":" + (to.otkId() == null ? "null" : "\"" + to.otkId() + "\"") + ",\"kv\":" + to.keyVersion()
                + ",\"n\":\"" + B64.encodeToString(nonce) + "\",\"c\":\"" + B64.encodeToString(box) + "\"}";
        return B64.encodeToString(json.getBytes(StandardCharsets.UTF_8));
    }

    /** Opens a client-sealed message. Returns null on any failure (malformed, unknown key version, forged). */
    public static String open(ReceiverKeys keys, String sealed) {
        try {
            JsonNode o = JSON.readTree(D64.decode(sealed));
            if (o == null || o.path("v").asInt(0) != 1) return null;
            byte[] ikA = D64.decode(o.path("ik").asText());
            byte[] ekA = D64.decode(o.path("ek").asText());
            byte[] spk = keys.spkSecretByVersion().apply(o.path("kv").asInt(-1));
            if (spk == null) return null;
            List<byte[]> dhs = new ArrayList<>(3);
            dhs.add(Nacl.scalarMult(spk, ikA));
            dhs.add(Nacl.scalarMult(keys.ikBoxSecret(), ekA));
            dhs.add(Nacl.scalarMult(spk, ekA));
            // The agent publishes no one-time prekeys; like the client, an unknown otk id is skipped (and the box then fails).
            byte[] key = kdf(dhs);
            byte[] plain = Nacl.secretboxOpen(D64.decode(o.path("c").asText()), D64.decode(o.path("n").asText()), key);
            Arrays.fill(key, (byte) 0);
            return plain == null ? null : new String(plain, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    static byte[] kdf(List<byte[]> dhs) {
        byte[][] parts = new byte[dhs.size() + 1][];
        parts[0] = KDF_PREFIX;
        for (int i = 0; i < dhs.size(); i++) parts[i + 1] = dhs.get(i);
        return Arrays.copyOf(Nacl.sha512(parts), Nacl.KEY);
    }

    private static String[] split2(String s, String what) {
        if (s == null) throw new IllegalArgumentException("missing " + what);
        String[] p = s.split("\\.", -1);
        if (p.length != 2 || p[0].isEmpty() || p[1].isEmpty()) throw new IllegalArgumentException("malformed " + what);
        return p;
    }

    private static byte[] filled(int n, byte v) { byte[] b = new byte[n]; Arrays.fill(b, v); return b; }
}
