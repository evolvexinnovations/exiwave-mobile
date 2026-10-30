package com.exiwave.identity.passkey;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.AuthService;
import com.exiwave.identity.PhoneNumbers;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import com.exiwave.identity.UserState;
import com.exiwave.identity.dto.AuthDtos.AuthResponse;
import com.exiwave.identity.dto.AuthDtos.DeviceInfo;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.webauthn4j.WebAuthnManager;
import com.webauthn4j.converter.AttestedCredentialDataConverter;
import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.credential.CredentialRecordImpl;
import com.webauthn4j.data.*;
import com.webauthn4j.data.attestation.authenticator.AttestedCredentialData;
import com.webauthn4j.data.attestation.authenticator.AuthenticatorData;
import com.webauthn4j.data.attestation.statement.COSEAlgorithmIdentifier;
import com.webauthn4j.data.attestation.statement.NoneAttestationStatement;
import com.webauthn4j.data.client.Origin;
import com.webauthn4j.data.client.challenge.DefaultChallenge;
import com.webauthn4j.server.ServerProperty;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.ByteBuffer;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Passkeys (WebAuthn) as a sign-in method next to the phone code. Registration happens while signed in;
 * sign-in verifies an assertion and then hands over to {@link AuthService#signInVerifiedUser}, so it ends
 * exactly like an OTP sign-in (account-state rules, two-step PIN on a new phone, single-device rule).
 * Options and responses use the WebAuthn Level 3 JSON encodings (base64url), so browsers'
 * {@code PublicKeyCredential.parseCreationOptionsFromJSON} and Android Credential Manager take them as-is.
 * Only "none" attestation is requested: we need the key, not the authenticator's make.
 */
@Service
public class PasskeyService implements AccountDataEraser {
    private static final Logger log = LoggerFactory.getLogger(PasskeyService.class);
    static final Duration CHALLENGE_TTL = Duration.ofMinutes(5);
    static final int MAX_PASSKEYS = 10;
    static final String PURPOSE_REGISTER = "REGISTER";
    static final String PURPOSE_LOGIN = "LOGIN";
    private static final String NOT_VERIFIED = "That passkey couldn't be verified. Please try again.";
    private static final String NOT_RECOGNISED = "That passkey isn't recognised. Sign in with your phone number instead.";
    private static final String EXPIRED = "That passkey request has expired. Please try again.";
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64D = Base64.getUrlDecoder();
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final List<PublicKeyCredentialParameters> ALGS = List.of(
            new PublicKeyCredentialParameters(PublicKeyCredentialType.PUBLIC_KEY, COSEAlgorithmIdentifier.ES256),
            new PublicKeyCredentialParameters(PublicKeyCredentialType.PUBLIC_KEY, COSEAlgorithmIdentifier.RS256));

    // ------------------------------------------------------------------ API shapes
    public record Options(UUID challengeId, Map<String, Object> publicKey) {}
    public record RegisterRequest(@NotNull UUID challengeId, @NotNull JsonNode credential, @Size(max = 64) String name) {}
    public record LoginOptionsRequest(@Size(max = 24) String phoneNumber) {}
    public record LoginRequest(@NotNull UUID challengeId, @NotNull JsonNode credential, @NotNull @Valid DeviceInfo device, UUID deviceId) {}
    public record Registered(UUID id, String name, Instant createdAt) {}
    public record PasskeyView(UUID id, String name, Instant createdAt, Instant lastUsedAt) {}

    private final PasskeyRepositories.Credentials credentials;
    private final PasskeyRepositories.Challenges challenges;
    private final UserRepository users;
    private final PhoneNumbers phones;
    private final AuthService auth;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final ObjectMapper mapper;
    private final String rpId;
    private final String rpName;
    private final Set<Origin> origins;
    private final ObjectConverter converter = new ObjectConverter();
    private final WebAuthnManager webAuthn = WebAuthnManager.createNonStrictWebAuthnManager(converter);
    private final AttestedCredentialDataConverter acdConverter = new AttestedCredentialDataConverter(converter);

    public PasskeyService(PasskeyRepositories.Credentials credentials, PasskeyRepositories.Challenges challenges, UserRepository users,
                          PhoneNumbers phones, AuthService auth, RateLimiter rateLimiter, AuditService audit, Clock clock,
                          MeterRegistry metrics, ObjectMapper mapper,
                          @Value("${exiwave.passkeys.rp-id:exiwave.org}") String rpId,
                          @Value("${exiwave.passkeys.rp-name:ExiWave}") String rpName,
                          @Value("${exiwave.passkeys.origins:https://exiwave.org,https://web.exiwave.org,https://www.exiwave.org}") String origins,
                          @Value("${exiwave.passkeys.android-origins:}") String androidOrigins) {
        this.credentials = credentials;
        this.challenges = challenges;
        this.users = users;
        this.phones = phones;
        this.auth = auth;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.clock = clock;
        this.metrics = metrics;
        this.mapper = mapper;
        this.rpId = rpId.trim();
        this.rpName = rpName.trim();
        Set<Origin> set = new LinkedHashSet<>();
        for (String o : (origins + "," + androidOrigins).split(",")) {
            String t = o.trim();
            if (t.isEmpty()) continue;
            try { set.add(new Origin(t)); } catch (RuntimeException e) { log.warn("ignoring invalid passkey origin '{}'", t); }
        }
        this.origins = Set.copyOf(set);
    }

    // ------------------------------------------------------------------ registration (signed in)

    @Transactional
    public Options registerOptions(AuthenticatedUser me) {
        rateLimiter.check("passkey:reg:" + me.userId(), 20, Duration.ofHours(1));
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        List<PasskeyEntities.Credential> mine = credentials.findByUserIdOrderByCreatedAtAsc(me.userId());
        if (mine.size() >= MAX_PASSKEYS) throw ApiException.invalidState("You can have up to " + MAX_PASSKEYS + " passkeys. Remove one first.");
        PasskeyEntities.Challenge ch = newChallenge(PURPOSE_REGISTER, me.userId());
        String accountName = user.getPhoneE164() != null ? user.getPhoneE164() : user.getUsername() != null ? "@" + user.getUsername() : "ExiWave account";
        String display = user.getDisplayName() == null || user.getDisplayName().isBlank() ? accountName : user.getDisplayName();
        Map<String, Object> pk = new LinkedHashMap<>();
        pk.put("rp", Map.of("id", rpId, "name", rpName));
        pk.put("user", Map.of("id", userHandle(me.userId()), "name", accountName, "displayName", display));
        pk.put("challenge", B64.encodeToString(ch.getChallenge()));
        pk.put("pubKeyCredParams", ALGS.stream().map(a -> Map.of("type", "public-key", "alg", a.getAlg().getValue())).toList());
        pk.put("timeout", CHALLENGE_TTL.toMillis());
        pk.put("excludeCredentials", mine.stream().map(PasskeyService::descriptor).toList());
        pk.put("authenticatorSelection", Map.of("residentKey", "required", "requireResidentKey", true, "userVerification", "required"));
        pk.put("attestation", "none");
        pk.put("extensions", Map.of("credProps", true));
        return new Options(ch.getId(), pk);
    }

    @Transactional(noRollbackFor = ApiException.class)
    public Registered register(AuthenticatedUser me, RegisterRequest req) {
        rateLimiter.check("passkey:reg:" + me.userId(), 20, Duration.ofHours(1));
        Instant now = clock.instant();
        PasskeyEntities.Challenge ch = useChallenge(req.challengeId(), PURPOSE_REGISTER, now);
        if (!me.userId().equals(ch.getUserId())) throw ApiException.badRequest(EXPIRED);
        if (credentials.countByUserId(me.userId()) >= MAX_PASSKEYS) throw ApiException.invalidState("You can have up to " + MAX_PASSKEYS + " passkeys. Remove one first.");

        RegistrationData data;
        try {
            JsonNode c = req.credential();
            JsonNode r = c.path("response");
            Set<String> transports = new LinkedHashSet<>();
            r.path("transports").forEach(t -> { if (t.isTextual()) transports.add(t.asText()); });
            RegistrationRequest rr = new RegistrationRequest(b64(r, "attestationObject"), b64(r, "clientDataJSON"),
                    extensionsJson(c), transports);
            data = webAuthn.verify(rr, new RegistrationParameters(serverProperty(ch), ALGS, true, true));
        } catch (ApiException e) {
            throw e;
        } catch (RuntimeException e) {
            metrics.counter("exiwave.auth.passkey", "step", "register", "outcome", "rejected").increment();
            log.info("passkey registration rejected: {}", e.getClass().getSimpleName());
            throw ApiException.badRequest(NOT_VERIFIED);
        }
        AuthenticatorData<?> ad = data.getAttestationObject().getAuthenticatorData();
        AttestedCredentialData acd = ad.getAttestedCredentialData();
        String credId = B64.encodeToString(acd.getCredentialId());
        if (credentials.findByCredentialId(credId).isPresent()) throw ApiException.conflict("That passkey is already registered.");
        String transports = data.getTransports() == null ? "" : String.join(",", data.getTransports().stream().map(AuthenticatorTransport::getValue).toList());
        String name = req.name() == null || req.name().isBlank() ? "Passkey" : req.name().strip();
        PasskeyEntities.Credential saved = credentials.save(new PasskeyEntities.Credential(me.userId(), credId, acdConverter.convert(acd), ad.getSignCount(),
                ad.isFlagUV(), ad.isFlagBE(), ad.isFlagBS(), transports.length() > 120 ? "" : transports, name, now));
        audit.success(me.userId(), me.deviceId(), "PASSKEY_ADDED", "passkey", saved.getId().toString());
        metrics.counter("exiwave.auth.passkey", "step", "register", "outcome", "ok").increment();
        return new Registered(saved.getId(), saved.getName(), saved.getCreatedAt());
    }

    @Transactional(readOnly = true)
    public List<PasskeyView> list(AuthenticatedUser me) {
        return credentials.findByUserIdOrderByCreatedAtAsc(me.userId()).stream()
                .map(c -> new PasskeyView(c.getId(), c.getName(), c.getCreatedAt(), c.getLastUsedAt())).toList();
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID id) {
        PasskeyEntities.Credential c = credentials.findByIdAndUserId(id, me.userId()).orElseThrow(() -> ApiException.notFound("Passkey"));
        credentials.delete(c);
        audit.success(me.userId(), me.deviceId(), "PASSKEY_REMOVED", "passkey", id.toString());
    }

    // ------------------------------------------------------------------ sign-in

    /** With a number: that account's passkeys are offered. Without one: discoverable ("pick a passkey"). Same shape either way. */
    @Transactional
    public Options loginOptions(LoginOptionsRequest req, String clientIpHash) {
        rateLimiter.check("passkey:opt:ip:" + clientIpHash, 30, Duration.ofMinutes(10));
        Instant now = clock.instant();
        challenges.deleteExpired(now.minus(Duration.ofHours(1)));
        UUID userId = null;
        List<PasskeyEntities.Credential> allowed = List.of();
        if (req != null && req.phoneNumber() != null && !req.phoneNumber().isBlank()) {
            String phoneHash = phones.hash(phones.normalize(req.phoneNumber()).e164());
            User u = users.findByPhoneHash(phoneHash).filter(x -> x.getState() != UserState.DELETED).orElse(null);
            if (u != null) {
                allowed = credentials.findByUserIdOrderByCreatedAtAsc(u.getId());
                if (!allowed.isEmpty()) userId = u.getId();
            }
        }
        PasskeyEntities.Challenge ch = newChallenge(PURPOSE_LOGIN, userId);
        Map<String, Object> pk = new LinkedHashMap<>();
        pk.put("challenge", B64.encodeToString(ch.getChallenge()));
        pk.put("timeout", CHALLENGE_TTL.toMillis());
        pk.put("rpId", rpId);
        pk.put("allowCredentials", allowed.stream().map(PasskeyService::descriptor).toList());
        pk.put("userVerification", "required");
        return new Options(ch.getId(), pk);
    }

    @Transactional(noRollbackFor = ApiException.class)
    public AuthResponse login(LoginRequest req, String clientIpHash) {
        rateLimiter.check("passkey:login:ip:" + clientIpHash, 30, Duration.ofMinutes(10));
        Instant now = clock.instant();
        PasskeyEntities.Challenge ch = useChallenge(req.challengeId(), PURPOSE_LOGIN, now);
        JsonNode c = req.credential();
        JsonNode r = c.path("response");
        PasskeyEntities.Credential stored;
        byte[] credentialId;
        try {
            credentialId = B64D.decode(c.path("rawId").isTextual() ? c.path("rawId").asText() : c.path("id").asText());
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest(NOT_RECOGNISED);
        }
        stored = credentials.findByCredentialId(B64.encodeToString(credentialId)).orElse(null);
        if (stored == null || (ch.getUserId() != null && !ch.getUserId().equals(stored.getUserId()))) {
            metrics.counter("exiwave.auth.passkey", "step", "login", "outcome", "unknown").increment();
            throw ApiException.badRequest(NOT_RECOGNISED);
        }
        rateLimiter.check("passkey:login:acct:" + stored.getUserId(), 20, Duration.ofMinutes(15));
        AuthenticationData data;
        try {
            byte[] handle = r.path("userHandle").isTextual() && !r.path("userHandle").asText().isEmpty() ? b64(r, "userHandle") : null;
            if (handle != null && !Arrays.equals(handle, uuidBytes(stored.getUserId()))) throw new IllegalArgumentException("user handle mismatch");
            AttestedCredentialData acd = acdConverter.convert(stored.getAttestedCredential());
            Set<AuthenticatorTransport> transports = new LinkedHashSet<>();
            for (String t : stored.getTransports().split(",")) if (!t.isBlank()) transports.add(AuthenticatorTransport.create(t));
            CredentialRecordImpl record = new CredentialRecordImpl(new NoneAttestationStatement(), stored.isUvInitialized(), stored.isBackupEligible(),
                    stored.isBackupState(), stored.getSignCount(), acd, null, null, null, transports);
            AuthenticationRequest ar = new AuthenticationRequest(credentialId, handle, b64(r, "authenticatorData"), b64(r, "clientDataJSON"),
                    extensionsJson(c), b64(r, "signature"));
            data = webAuthn.verify(ar, new AuthenticationParameters(serverProperty(ch), record, List.of(credentialId), true, true));
        } catch (RuntimeException e) {
            metrics.counter("exiwave.auth.passkey", "step", "login", "outcome", "rejected").increment();
            audit.record(stored.getUserId(), null, "PASSKEY_SIGN_IN_FAILED", "passkey", stored.getId().toString(), "DENIED", null);
            log.info("passkey assertion rejected: {}", e.getClass().getSimpleName());
            throw ApiException.badRequest(NOT_VERIFIED);
        }
        AuthenticatorData<?> ad = data.getAuthenticatorData();
        stored.used(Math.max(stored.getSignCount(), ad.getSignCount()), ad.isFlagUV(), ad.isFlagBS(), now);
        credentials.save(stored);
        metrics.counter("exiwave.auth.passkey", "step", "login", "outcome", "ok").increment();
        return auth.signInVerifiedUser(stored.getUserId(), req.device(), req.deviceId(), "passkey");
    }

    // ------------------------------------------------------------------ helpers

    private PasskeyEntities.Challenge newChallenge(String purpose, UUID userId) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        Instant now = clock.instant();
        return challenges.save(new PasskeyEntities.Challenge(purpose, userId, bytes, now, now.plus(CHALLENGE_TTL)));
    }

    /** Single use: consumed before verification, so a failed or replayed response can't try again. */
    private PasskeyEntities.Challenge useChallenge(UUID id, String purpose, Instant now) {
        PasskeyEntities.Challenge ch = challenges.findById(id).filter(x -> purpose.equals(x.getPurpose()))
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, EXPIRED));
        if (!ch.isUsable(now)) throw new ApiException(ErrorCode.VALIDATION_FAILED, EXPIRED);
        ch.consume(now);
        challenges.save(ch);
        return ch;
    }

    private ServerProperty serverProperty(PasskeyEntities.Challenge ch) {
        return new ServerProperty(origins, rpId, new DefaultChallenge(ch.getChallenge()));
    }

    private String extensionsJson(JsonNode credential) {
        JsonNode ext = credential.path("clientExtensionResults");
        try { return ext.isObject() ? mapper.writeValueAsString(ext) : null; } catch (Exception e) { return null; }
    }

    private static Map<String, Object> descriptor(PasskeyEntities.Credential c) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("type", "public-key");
        d.put("id", c.getCredentialId());
        if (!c.getTransports().isBlank()) d.put("transports", List.of(c.getTransports().split(",")));
        return d;
    }

    private static byte[] b64(JsonNode n, String field) {
        JsonNode v = n.path(field);
        if (!v.isTextual()) throw new IllegalArgumentException("missing " + field);
        return B64D.decode(v.asText());
    }

    static byte[] uuidBytes(UUID id) {
        return ByteBuffer.allocate(16).putLong(id.getMostSignificantBits()).putLong(id.getLeastSignificantBits()).array();
    }

    /** WebAuthn user handle: the account id's 16 bytes (never the phone number). */
    static String userHandle(UUID id) { return B64.encodeToString(uuidBytes(id)); }

    @Override
    public String domain() { return "passkeys"; }

    @Override
    public void eraseUserData(UUID userId) {
        credentials.deleteByUserId(userId);
        challenges.deleteByUserId(userId);
    }
}
