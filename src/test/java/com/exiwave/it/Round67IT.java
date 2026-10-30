package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import com.webauthn4j.converter.AttestationObjectConverter;
import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.data.attestation.AttestationObject;
import com.webauthn4j.data.attestation.authenticator.AAGUID;
import com.webauthn4j.data.attestation.authenticator.AttestedCredentialData;
import com.webauthn4j.data.attestation.authenticator.AuthenticatorData;
import com.webauthn4j.data.attestation.authenticator.EC2COSEKey;
import com.webauthn4j.data.attestation.statement.COSEAlgorithmIdentifier;
import com.webauthn4j.data.attestation.statement.NoneAttestationStatement;
import com.webauthn4j.data.extension.authenticator.RegistrationExtensionAuthenticatorOutput;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** Rounds 6–7 WhatsApp parity: translate & writing help, GIF search, community announcements, passkeys, profile languages. */
class Round67IT extends AbstractIT {
    private static final String CT = Base64.getEncoder().encodeToString("opaque".getBytes(StandardCharsets.UTF_8));
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final String ORIGIN = "https://web.exiwave.org";
    private static final String RP_ID = "exiwave.org";

    @Autowired JdbcTemplate jdbc;

    // ------------------------------------------------------------------ assistant text tools

    @Test
    void translateAndRewrite_withoutProvider_sayNotAvailable() throws Exception {
        Session me = signUp();
        JsonNode t = body(postJson("/api/v1/assistant/translate", me, Map.of("text", "నమస్కారం", "targetLang", "en")).andExpect(status(409)).andReturn());
        assertThat(t.get("message").asText()).isEqualTo("Translation isn't available right now.");
        JsonNode r = body(postJson("/api/v1/assistant/rewrite", me, Map.of("text", "pls come tmrw", "style", "formal")).andExpect(status(409)).andReturn());
        assertThat(r.get("message").asText()).isEqualTo("Writing help isn't available right now.");
        // validation still applies first
        postJson("/api/v1/assistant/rewrite", me, Map.of("text", "hi", "style", "poetic")).andExpect(status(400));
        postJson("/api/v1/assistant/translate", me, Map.of("text", "x".repeat(4001), "targetLang", "en")).andExpect(status(400));
        postJson("/api/v1/assistant/translate", me, Map.of("text", "hello")).andExpect(status(400));
    }

    // ------------------------------------------------------------------ GIFs

    @Test
    void gifs_withoutKey_areUnavailable() throws Exception {
        Session me = signUp();
        for (String path : List.of("/api/v1/gifs/search?q=cat&limit=5", "/api/v1/gifs/trending", "/api/v1/gifs/stickers/search?q=hi", "/api/v1/gifs/stickers/trending?limit=3")) {
            JsonNode d = data(getAs(path, me).andExpect(status(200)).andReturn());
            assertThat(d.get("available").asBoolean()).as(path).isFalse();
            assertThat(d.get("items")).as(path).isEmpty();
        }
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/gifs/trending")).andExpect(status(401));
    }

    // ------------------------------------------------------------------ community announcements

    @Test
    void communityAnnouncements_mirrorMembership_onlyAdminsPost() throws Exception {
        Session owner = signUp(), member = signUp(), mod = signUp();
        JsonNode c = data(postJson("/api/v1/circles", owner, Map.of("name", "Lakeview Residents", "kind", "INTEREST")).andExpect(status(200)).andReturn());
        String circleId = c.get("id").asText();
        assertThat(c.hasNonNull("announcementGroupId")).isTrue();
        String groupId = c.get("announcementGroupId").asText();

        JsonNode g = data(getAs("/api/v1/groups/" + groupId, owner).andExpect(status(200)).andReturn());
        assertThat(g.get("onlyAdminsPost").asBoolean()).isTrue();
        assertThat(g.get("myRole").asText()).isEqualTo("OWNER");
        assertThat(g.get("name").asText()).isEqualTo("Lakeview Residents");

        // joining the community puts you in the announcement group as a member
        postJson("/api/v1/circles/" + circleId + "/invites", owner, Map.of("userIds", List.of(member.userId(), mod.userId()))).andExpect(status(200));
        assertThat(data(getAs("/api/v1/groups/" + groupId, member).andExpect(status(200)).andReturn()).get("myRole").asText()).isEqualTo("MEMBER");
        assertThat(data(getAs("/api/v1/circles/" + circleId, member).andReturn()).get("announcementGroupId").asText()).isEqualTo(groupId);

        // only admins post
        postJson("/api/v1/messages/group", member, Map.of("groupId", groupId, "clientMessageId", "a1", "contentType", "text", "ciphertext", CT)).andExpect(status(403));
        postJson("/api/v1/messages/group", owner, Map.of("groupId", groupId, "clientMessageId", "a2", "contentType", "text", "ciphertext", CT)).andExpect(status(200));

        // community moderators are group admins (and may post)
        mvc.perform(auth(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/v1/circles/" + circleId + "/members/" + mod.userId() + "/role?role=MODERATOR"), owner))
                .andExpect(status(200));
        assertThat(data(getAs("/api/v1/groups/" + groupId, mod).andReturn()).get("myRole").asText()).isEqualTo("ADMIN");
        postJson("/api/v1/messages/group", mod, Map.of("groupId", groupId, "clientMessageId", "a3", "contentType", "text", "ciphertext", CT)).andExpect(status(200));

        // membership is managed by the community: no direct leave / add / open posting
        postJson("/api/v1/groups/" + groupId + "/leave", member).andExpect(status(409));
        patchJson("/api/v1/groups/" + groupId + "/settings", owner, Map.of("whoCanSendMessages", "ALL_MEMBERS")).andExpect(status(409));
        getAs("/api/v1/groups/" + groupId + "/invite-link", owner).andExpect(status(409));

        // admins only for the endpoint; it is idempotent
        postJson("/api/v1/circles/" + circleId + "/announcements", member).andExpect(status(403));
        assertThat(data(postJson("/api/v1/circles/" + circleId + "/announcements", owner).andExpect(status(200)).andReturn()).get("groupId").asText()).isEqualTo(groupId);

        // leaving / being removed from the community takes you out of the group
        postJson("/api/v1/circles/" + circleId + "/leave", member).andExpect(status(200));
        getAs("/api/v1/groups/" + groupId, member).andExpect(status(404));
        deleteAs("/api/v1/circles/" + circleId + "/members/" + mod.userId(), owner).andExpect(status(200));
        getAs("/api/v1/groups/" + groupId, mod).andExpect(status(404));
        JsonNode left = data(getAs("/api/v1/groups/" + groupId + "/members", owner).andExpect(status(200)).andReturn());
        assertThat(left).hasSize(1);

        // deleting the community deletes its announcement group
        deleteAs("/api/v1/circles/" + circleId, owner).andExpect(status(200));
        getAs("/api/v1/groups/" + groupId, owner).andExpect(status(404));
    }

    @Test
    void communityAnnouncements_backfilledForOldCommunity() throws Exception {
        Session owner = signUp(), member = signUp();
        String circleId = data(postJson("/api/v1/circles", owner, Map.of("name", "Old Club", "kind", "FRIENDS")).andReturn()).get("id").asText();
        postJson("/api/v1/circles/" + circleId + "/invites", owner, Map.of("userIds", List.of(member.userId()))).andExpect(status(200));
        // simulate a community created before announcements existed
        String oldGroup = data(getAs("/api/v1/circles/" + circleId, owner).andReturn()).get("announcementGroupId").asText();
        jdbc.update("UPDATE circle SET announcement_group_id = NULL WHERE id = ?", UUID.fromString(circleId));
        assertThat(data(getAs("/api/v1/circles/" + circleId, owner).andReturn()).hasNonNull("announcementGroupId")).isFalse();

        String gid = data(postJson("/api/v1/circles/" + circleId + "/announcements", owner).andExpect(status(200)).andReturn()).get("groupId").asText();
        assertThat(gid).isNotEqualTo(oldGroup);
        assertThat(data(getAs("/api/v1/groups/" + gid, member).andExpect(status(200)).andReturn()).get("myRole").asText()).isEqualTo("MEMBER");
        assertThat(data(getAs("/api/v1/groups/" + gid, owner).andReturn()).get("myRole").asText()).isEqualTo("OWNER");
    }

    // ------------------------------------------------------------------ profile languages

    @Test
    void profileLanguages_roundTripAndValidation() throws Exception {
        Session me = signUp(), other = signUp();
        assertThat(data(getAs("/api/v1/users/me", me).andReturn()).get("languages")).isEmpty();
        JsonNode m = data(patchJson("/api/v1/users/me", me, Map.of("languages", List.of("TE", "en", "te"))).andExpect(status(200)).andReturn());
        assertThat(m.get("languages").toString()).isEqualTo("[\"te\",\"en\"]");
        assertThat(data(getAs("/api/v1/users/me", me).andReturn()).get("languages").toString()).isEqualTo("[\"te\",\"en\"]");
        // visible to others on the profile, like the name
        assertThat(data(getAs("/api/v1/contacts/profile/" + me.userId(), other).andExpect(status(200)).andReturn()).get("languages").toString()).isEqualTo("[\"te\",\"en\"]");
        // other fields left alone keep the languages
        patchJson("/api/v1/users/me", me, Map.of("about", "Hi")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/users/me", me).andReturn()).get("languages")).hasSize(2);

        patchJson("/api/v1/users/me", me, Map.of("languages", List.of("en", "te", "ta", "hi", "kn", "ml"))).andExpect(status(400));
        patchJson("/api/v1/users/me", me, Map.of("languages", List.of("english"))).andExpect(status(400));
        patchJson("/api/v1/users/me", me, Map.of("languages", List.of("e1"))).andExpect(status(400));
        assertThat(data(patchJson("/api/v1/users/me", me, Map.of("languages", List.of())).andExpect(status(200)).andReturn()).get("languages")).isEmpty();
    }

    // ------------------------------------------------------------------ passkeys

    /** A software passkey (EC P-256, "none" attestation), standing in for the phone's or browser's authenticator. */
    private static final class SoftwareAuthenticator {
        final KeyPair keys;
        final byte[] credentialId = new byte[32];
        int counter = 0;

        SoftwareAuthenticator() throws Exception {
            KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
            g.initialize(new ECGenParameterSpec("secp256r1"));
            keys = g.generateKeyPair();
            new SecureRandom().nextBytes(credentialId);
        }

        String id() { return B64.encodeToString(credentialId); }

        Map<String, Object> register(String challenge, String origin) throws Exception {
            byte flags = (byte) (AuthenticatorData.BIT_UP | AuthenticatorData.BIT_UV | AuthenticatorData.BIT_AT);
            AttestedCredentialData acd = new AttestedCredentialData(AAGUID.ZERO, credentialId,
                    EC2COSEKey.create((ECPublicKey) keys.getPublic(), COSEAlgorithmIdentifier.ES256));
            AuthenticatorData<RegistrationExtensionAuthenticatorOutput> ad = new AuthenticatorData<>(sha256(RP_ID.getBytes(StandardCharsets.UTF_8)), flags, 0, acd);
            byte[] attObj = new AttestationObjectConverter(new ObjectConverter()).convertToBytes(new AttestationObject(ad, new NoneAttestationStatement()));
            byte[] clientData = clientData("webauthn.create", challenge, origin);
            return Map.of("id", id(), "rawId", id(), "type", "public-key", "authenticatorAttachment", "platform", "clientExtensionResults", Map.of("credProps", Map.of("rk", true)),
                    "response", Map.of("clientDataJSON", B64.encodeToString(clientData), "attestationObject", B64.encodeToString(attObj), "transports", List.of("internal", "hybrid")));
        }

        Map<String, Object> assert_(String challenge, String origin, UUID userId, PrivateKey signer) throws Exception {
            counter++;
            byte[] authData = ByteBuffer.allocate(37).put(sha256(RP_ID.getBytes(StandardCharsets.UTF_8)))
                    .put((byte) (AuthenticatorData.BIT_UP | AuthenticatorData.BIT_UV)).putInt(counter).array();
            byte[] clientData = clientData("webauthn.get", challenge, origin);
            Signature s = Signature.getInstance("SHA256withECDSA");
            s.initSign(signer);
            s.update(authData);
            s.update(sha256(clientData));
            byte[] handle = ByteBuffer.allocate(16).putLong(userId.getMostSignificantBits()).putLong(userId.getLeastSignificantBits()).array();
            return Map.of("id", id(), "rawId", id(), "type", "public-key", "clientExtensionResults", Map.of(),
                    "response", Map.of("clientDataJSON", B64.encodeToString(clientData), "authenticatorData", B64.encodeToString(authData),
                            "signature", B64.encodeToString(s.sign()), "userHandle", B64.encodeToString(handle)));
        }

        Map<String, Object> assert_(String challenge, String origin, UUID userId) throws Exception { return assert_(challenge, origin, userId, keys.getPrivate()); }

        private static byte[] clientData(String type, String challenge, String origin) {
            return ("{\"type\":\"" + type + "\",\"challenge\":\"" + challenge + "\",\"origin\":\"" + origin + "\",\"crossOrigin\":false}").getBytes(StandardCharsets.UTF_8);
        }
    }

    private static byte[] sha256(byte[] b) throws Exception { return MessageDigest.getInstance("SHA-256").digest(b); }

    private org.springframework.test.web.servlet.ResultActions anon(String path, Object body) throws Exception {
        String ip = "10.77." + (int) (Math.random() * 250 + 1) + "." + (int) (Math.random() * 250 + 1);
        return mvc.perform(post(path).with(r -> { r.setRemoteAddr(ip); return r; }).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)));
    }

    private static Map<String, Object> device() { return Map.of("name", "Chrome", "platform", "WEB", "appVersion", "1.0.0"); }

    private JsonNode loginOptions(Object body) throws Exception {
        return data(anon("/api/v1/auth/passkeys/login/options", body).andExpect(status(200)).andReturn());
    }

    @Test
    void passkeys_registerListSignInAndRemove_withSoftwareKey() throws Exception {
        Session me = signUp();
        SoftwareAuthenticator key = new SoftwareAuthenticator();

        // registration options: WebAuthn JSON shapes
        JsonNode opt = data(postJson("/api/v1/auth/passkeys/register/options", me).andExpect(status(200)).andReturn());
        JsonNode pk = opt.get("publicKey");
        assertThat(pk.get("rp").get("id").asText()).isEqualTo(RP_ID);
        assertThat(pk.get("user").get("name").asText()).isEqualTo(me.phone());
        assertThat(pk.get("challenge").asText()).matches("[A-Za-z0-9_-]{43}");
        assertThat(pk.get("pubKeyCredParams").get(0).get("alg").asInt()).isEqualTo(-7);
        assertThat(pk.get("authenticatorSelection").get("residentKey").asText()).isEqualTo("required");
        assertThat(pk.get("attestation").asText()).isEqualTo("none");

        // a response for the wrong origin / wrong challenge is refused, and burns the challenge
        postJson("/api/v1/auth/passkeys/register", me, Map.of("challengeId", opt.get("challengeId").asText(),
                "credential", key.register(pk.get("challenge").asText(), "https://evil.example"))).andExpect(status(400));
        postJson("/api/v1/auth/passkeys/register", me, Map.of("challengeId", opt.get("challengeId").asText(),
                "credential", key.register(pk.get("challenge").asText(), ORIGIN))).andExpect(status(400));
        opt = data(postJson("/api/v1/auth/passkeys/register/options", me).andExpect(status(200)).andReturn());
        postJson("/api/v1/auth/passkeys/register", me, Map.of("challengeId", opt.get("challengeId").asText(),
                "credential", key.register(B64.encodeToString(new byte[32]), ORIGIN))).andExpect(status(400));

        // a valid "none"-attestation registration
        opt = data(postJson("/api/v1/auth/passkeys/register/options", me).andExpect(status(200)).andReturn());
        JsonNode reg = data(postJson("/api/v1/auth/passkeys/register", me, Map.of("challengeId", opt.get("challengeId").asText(),
                "credential", key.register(opt.get("publicKey").get("challenge").asText(), ORIGIN), "name", "My laptop")).andExpect(status(200)).andReturn());
        assertThat(reg.get("name").asText()).isEqualTo("My laptop");
        String passkeyId = reg.get("id").asText();
        JsonNode list = data(getAs("/api/v1/auth/passkeys", me).andExpect(status(200)).andReturn());
        assertThat(list).hasSize(1);
        assertThat(list.get(0).hasNonNull("lastUsedAt")).isFalse();
        // it is now excluded from new registrations
        JsonNode again = data(postJson("/api/v1/auth/passkeys/register/options", me).andReturn());
        assertThat(again.get("publicKey").get("excludeCredentials").get(0).get("id").asText()).isEqualTo(key.id());

        // sign-in with the number: the passkey is offered
        JsonNode lo = loginOptions(Map.of("phoneNumber", me.phone()));
        assertThat(lo.get("publicKey").get("rpId").asText()).isEqualTo(RP_ID);
        assertThat(lo.get("publicKey").get("allowCredentials").get(0).get("id").asText()).isEqualTo(key.id());
        Map<String, Object> assertion = key.assert_(lo.get("publicKey").get("challenge").asText(), ORIGIN, me.userId());
        JsonNode session = data(anon("/api/v1/auth/passkeys/login", Map.of("challengeId", lo.get("challengeId").asText(), "credential", assertion, "device", device()))
                .andExpect(status(200)).andReturn());
        assertThat(session.get("userId").asText()).isEqualTo(me.userId().toString());
        Session web = new Session(me.userId(), UUID.fromString(session.get("deviceId").asText()), session.get("token").asText(), session.get("refreshToken").asText(), me.phone());
        getAs("/api/v1/users/me", web).andExpect(status(200));
        assertThat(data(getAs("/api/v1/auth/passkeys", me).andReturn()).get(0).hasNonNull("lastUsedAt")).isTrue();

        // challenges are single-use
        anon("/api/v1/auth/passkeys/login", Map.of("challengeId", lo.get("challengeId").asText(), "credential", assertion, "device", device())).andExpect(status(400));

        // discoverable sign-in (no number) works too
        JsonNode disc = loginOptions(Map.of());
        assertThat(disc.get("publicKey").get("allowCredentials")).isEmpty();
        anon("/api/v1/auth/passkeys/login", Map.of("challengeId", disc.get("challengeId").asText(),
                "credential", key.assert_(disc.get("publicKey").get("challenge").asText(), ORIGIN, me.userId()), "device", device(),
                "deviceId", web.deviceId().toString())).andExpect(status(200));

        // a signature from another key is refused
        JsonNode bad = loginOptions(Map.of());
        KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
        g.initialize(new ECGenParameterSpec("secp256r1"));
        anon("/api/v1/auth/passkeys/login", Map.of("challengeId", bad.get("challengeId").asText(),
                "credential", key.assert_(bad.get("publicKey").get("challenge").asText(), ORIGIN, me.userId(), g.generateKeyPair().getPrivate()), "device", device()))
                .andExpect(status(400));

        // expired challenges are refused
        JsonNode old = loginOptions(Map.of());
        jdbc.update("UPDATE passkey_challenge SET expires_at = now() - interval '1 minute' WHERE id = ?", UUID.fromString(old.get("challengeId").asText()));
        anon("/api/v1/auth/passkeys/login", Map.of("challengeId", old.get("challengeId").asText(),
                "credential", key.assert_(old.get("publicKey").get("challenge").asText(), ORIGIN, me.userId()), "device", device())).andExpect(status(400));

        // a registration challenge can't be used to sign in, and unknown challenge ids are refused
        JsonNode regOpt = data(postJson("/api/v1/auth/passkeys/register/options", me).andReturn());
        anon("/api/v1/auth/passkeys/login", Map.of("challengeId", regOpt.get("challengeId").asText(),
                "credential", key.assert_(regOpt.get("publicKey").get("challenge").asText(), ORIGIN, me.userId()), "device", device())).andExpect(status(400));
        anon("/api/v1/auth/passkeys/login", Map.of("challengeId", UUID.randomUUID().toString(), "credential", assertion, "device", device())).andExpect(status(400));

        // removing it: no longer listed, offered or accepted
        Session other = signUp();
        deleteAs("/api/v1/auth/passkeys/" + passkeyId, other).andExpect(status(404));
        deleteAs("/api/v1/auth/passkeys/" + passkeyId, me).andExpect(status(200));
        assertThat(data(getAs("/api/v1/auth/passkeys", me).andReturn())).isEmpty();
        JsonNode gone = loginOptions(Map.of("phoneNumber", me.phone()));
        assertThat(gone.get("publicKey").get("allowCredentials")).isEmpty();
        anon("/api/v1/auth/passkeys/login", Map.of("challengeId", gone.get("challengeId").asText(),
                "credential", key.assert_(gone.get("publicKey").get("challenge").asText(), ORIGIN, me.userId()), "device", device())).andExpect(status(400));
    }

    @Test
    void passkeySignIn_onNewDevice_stillAsksForTwoStepPin() throws Exception {
        Session me = signUp();
        SoftwareAuthenticator key = new SoftwareAuthenticator();
        JsonNode opt = data(postJson("/api/v1/auth/passkeys/register/options", me).andReturn());
        postJson("/api/v1/auth/passkeys/register", me, Map.of("challengeId", opt.get("challengeId").asText(),
                "credential", key.register(opt.get("publicKey").get("challenge").asText(), ORIGIN))).andExpect(status(200));
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "135790")).andExpect(status(200));

        JsonNode lo = loginOptions(Map.of("phoneNumber", me.phone()));
        JsonNode r = data(anon("/api/v1/auth/passkeys/login", Map.of("challengeId", lo.get("challengeId").asText(),
                "credential", key.assert_(lo.get("publicKey").get("challenge").asText(), ORIGIN, me.userId()), "device", device())).andExpect(status(200)).andReturn());
        assertThat(r.hasNonNull("token")).isFalse();
        String challengeId = r.get("twoStep").get("challengeId").asText();
        JsonNode done = data(anon("/api/v1/auth/two-step/verify", Map.of("challengeId", challengeId, "pin", "135790")).andExpect(status(200)).andReturn());
        assertThat(done.get("userId").asText()).isEqualTo(me.userId().toString());
        assertThat(done.get("token").asText()).isNotBlank();
    }

    @Test
    void passkeyEndpoints_needSignInExceptLogin() throws Exception {
        mvc.perform(post("/api/v1/auth/passkeys/register/options").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status(401));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/auth/passkeys")).andExpect(status(401));
        anon("/api/v1/auth/passkeys/login/options", Map.of("phoneNumber", "+919000000001")).andExpect(status(200));
        anon("/api/v1/auth/passkeys/login", Map.of("challengeId", UUID.randomUUID().toString(), "credential", Map.of("id", "AAAA"), "device", device())).andExpect(status(400));
    }
}
