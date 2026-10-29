package com.exiwave.connect.business;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Pins byte compatibility with the mobile client. Vectors come from tweetnacl via
 * src/test/resources/connect/nacl-vectors.gen.js (the same construction as exiwave-mobile/src/core/crypto/e2ee.ts).
 */
class X3dhInteropTest {
    private static JsonNode v;
    private static final Base64.Decoder D = Base64.getDecoder();

    @BeforeAll
    static void load() throws Exception {
        try (InputStream in = X3dhInteropTest.class.getResourceAsStream("/connect/nacl-vectors.json")) {
            v = new ObjectMapper().readTree(in);
        }
    }

    private static byte[] b(JsonNode n) { return D.decode(n.asText()); }

    @Test
    void derivesTheSamePublicKeysAndSignatureAsTweetnacl() {
        JsonNode a = v.get("agent");
        byte[] boxPub = Nacl.boxPublic(b(a.get("ikBoxSk")));
        byte[] signPub = Nacl.signPublic(b(a.get("ikSignSeed")));
        assertThat(X3dh.identityKey(boxPub, signPub)).isEqualTo(a.get("identityKey").asText());
        byte[] spkPub = Nacl.boxPublic(b(a.get("spkSk")));
        assertThat(X3dh.signedPrekey(spkPub, Nacl.signDetached(spkPub, b(a.get("ikSignSeed"))))).isEqualTo(a.get("signedPrekey").asText());
    }

    @Test
    void opensWhatTheMobileClientSealed() {
        JsonNode a = v.get("agent");
        byte[] spk = b(a.get("spkSk"));
        X3dh.ReceiverKeys keys = new X3dh.ReceiverKeys(b(a.get("ikBoxSk")), kv -> kv == 3 ? spk : null);
        for (JsonNode m : v.get("toAgent")) assertThat(X3dh.open(keys, m.get("sealed").asText())).isEqualTo(m.get("plaintext").asText());
    }

    @Test
    void sealsExactlyWhatTheMobileClientWouldProduce() {
        JsonNode a = v.get("agent"), c = v.get("customer");
        byte[] agentSk = b(a.get("ikBoxSk"));
        X3dh.SenderIdentity me = new X3dh.SenderIdentity(agentSk, Nacl.boxPublic(agentSk));
        X3dh.Bundle to = X3dh.Bundle.parse("dev-1", c.get("identityKey").asText(), c.get("signedPrekey").asText(), null, 1);
        for (JsonNode m : v.get("toCustomer")) {
            assertThat(X3dh.seal(me, to, m.get("plaintext").asText(), b(m.get("ephSk")), b(m.get("nonce")))).isEqualTo(m.get("sealed").asText());
        }
    }

    @Test
    void roundTripsWithRandomKeysAndRejectsTampering() {
        byte[] custBox = Nacl.random(32), custSign = Nacl.random(32), custSpk = Nacl.random(32);
        byte[] spkPub = Nacl.boxPublic(custSpk);
        X3dh.Bundle to = X3dh.Bundle.parse("d", X3dh.identityKey(Nacl.boxPublic(custBox), Nacl.signPublic(custSign)),
                X3dh.signedPrekey(spkPub, Nacl.signDetached(spkPub, custSign)), null, 7);
        byte[] agentSk = Nacl.random(32);
        String sealed = X3dh.seal(new X3dh.SenderIdentity(agentSk, Nacl.boxPublic(agentSk)), to, "{\"text\":\"Welcome\"}");
        X3dh.ReceiverKeys cust = new X3dh.ReceiverKeys(custBox, kv -> kv == 7 ? custSpk : null);
        assertThat(X3dh.open(cust, sealed)).isEqualTo("{\"text\":\"Welcome\"}");
        assertThat(X3dh.open(new X3dh.ReceiverKeys(custBox, kv -> null), sealed)).isNull();     // unknown key version
        assertThat(X3dh.open(new X3dh.ReceiverKeys(Nacl.random(32), kv -> custSpk), sealed)).isNull(); // wrong identity key
        assertThat(X3dh.open(cust, "not-base64!")).isNull();
    }

    @Test
    void rejectsATamperedCiphertextFromTheClient() {
        JsonNode a = v.get("agent");
        byte[] spk = b(a.get("spkSk"));
        assertThat(X3dh.open(new X3dh.ReceiverKeys(b(a.get("ikBoxSk")), kv -> spk), v.get("tampered").asText())).isNull();
    }

    @Test
    void refusesToSealToABundleWithABadPrekeySignature() {
        JsonNode c = v.get("customer");
        String[] spk = c.get("signedPrekey").asText().split("\\.");
        byte[] sig = D.decode(spk[1]);
        sig[0] ^= 1;
        X3dh.Bundle forged = X3dh.Bundle.parse("d", c.get("identityKey").asText(), spk[0] + "." + Base64.getEncoder().encodeToString(sig), null, 1);
        byte[] sk = Nacl.random(32);
        assertThatThrownBy(() -> X3dh.seal(new X3dh.SenderIdentity(sk, Nacl.boxPublic(sk)), forged, "x")).isInstanceOf(IllegalArgumentException.class);
    }
}
