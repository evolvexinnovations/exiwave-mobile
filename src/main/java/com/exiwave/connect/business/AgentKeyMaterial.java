package com.exiwave.connect.business;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.util.Base64;

/**
 * Private key material of a hosted business agent device: X25519 identity (box), Ed25519 identity (sign seed) and
 * the X25519 signed prekey. Serialized only to be encrypted by {@code SecretCipher}; never logged, never returned by an API.
 */
public record AgentKeyMaterial(byte[] ikBoxSecret, byte[] ikSignSeed, byte[] spkSecret) {
    private static final ObjectMapper JSON = new ObjectMapper();

    public static AgentKeyMaterial generate() { return new AgentKeyMaterial(Nacl.random(32), Nacl.random(32), Nacl.random(32)); }

    /** Same identity, new signed prekey (rotation). */
    public AgentKeyMaterial withNewPrekey() { return new AgentKeyMaterial(ikBoxSecret, ikSignSeed, Nacl.random(32)); }

    public byte[] ikBoxPublic() { return Nacl.boxPublic(ikBoxSecret); }

    /** Device {@code identityKey} field: base64(X25519 pub) "." base64(Ed25519 pub). */
    public String identityKey() { return X3dh.identityKey(ikBoxPublic(), Nacl.signPublic(ikSignSeed)); }

    /** Device {@code signedPrekey} field: base64(spk pub) "." base64(Ed25519 signature over it). */
    public String signedPrekey() {
        byte[] spkPub = Nacl.boxPublic(spkSecret);
        return X3dh.signedPrekey(spkPub, Nacl.signDetached(spkPub, ikSignSeed));
    }

    public X3dh.SenderIdentity sender() { return new X3dh.SenderIdentity(ikBoxSecret, ikBoxPublic()); }

    public String toJson() {
        Base64.Encoder e = Base64.getEncoder();
        return "{\"ikBox\":\"" + e.encodeToString(ikBoxSecret) + "\",\"ikSign\":\"" + e.encodeToString(ikSignSeed) + "\",\"spk\":\"" + e.encodeToString(spkSecret) + "\"}";
    }

    public static AgentKeyMaterial fromJson(String json) {
        try {
            JsonNode n = JSON.readTree(json);
            Base64.Decoder d = Base64.getDecoder();
            return new AgentKeyMaterial(d.decode(n.get("ikBox").asText()), d.decode(n.get("ikSign").asText()), d.decode(n.get("spk").asText()));
        } catch (Exception e) {
            throw new IllegalStateException("unreadable agent key material");
        }
    }

    /** Never print key bytes. */
    @Override public String toString() { return "AgentKeyMaterial[redacted]"; }
}
