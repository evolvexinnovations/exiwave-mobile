package com.exiwave.calls;

import com.exiwave.calls.dto.CallDtos.*;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.privacy.Decision;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Call signalling state machine. RINGING → ACCEPTED → CONNECTED → ENDED, with ENDED reachable from
 * every state (DECLINED, CANCELLED, BUSY, TIMEOUT, FAILED, MAX_DURATION, COMPLETED). Signalling
 * payloads are relayed opaquely between the two participant devices; the backend never carries
 * media. Call privacy is enforced on initiation with the CALL channel policy.
 */
@Service
public class CallService implements AccountDataEraser {
    private final CallSessionRepository calls;
    private final DeviceRepository devices;
    private final CommunicationAuthorizationService authz;
    private final RateLimiter rateLimiter;
    private final ApplicationEventPublisher events;
    private final AuditService audit;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final MeterRegistry metrics;

    // Admin Console → ExiWave App (4 Dec): app-wide switches. Optional so tests building this by hand still work.
    private com.exiwave.appadmin.FeatureSwitches features;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setFeatureSwitches(com.exiwave.appadmin.FeatureSwitches features) { this.features = features; }

    public CallService(CallSessionRepository calls, DeviceRepository devices, CommunicationAuthorizationService authz,
                       RateLimiter rateLimiter, ApplicationEventPublisher events, AuditService audit, ExiWaveProperties props,
                       Clock clock, MeterRegistry metrics) {
        this.calls = calls;
        this.devices = devices;
        this.authz = authz;
        this.rateLimiter = rateLimiter;
        this.events = events;
        this.audit = audit;
        this.props = props;
        this.clock = clock;
        this.metrics = metrics;
    }

    // ------------------------------------------------------------------ lifecycle

    @Transactional
    public CallView initiate(AuthenticatedUser me, InitiateRequest req) {
        if (features != null) features.require("CALLS");
        rateLimiter.check("call:init:" + me.userId(), 30, Duration.ofMinutes(10));
        if (req.calleeId().equals(me.userId())) throw ApiException.badRequest("You cannot call yourself.");
        Decision decision = authz.authorize(me.userId(), req.calleeId(), "VIDEO".equals(req.media()) ? Channel.VIDEO_CALL : Channel.CALL);
        if (!decision.authorized()) {
            metrics.counter("exiwave.calls.rejected", "reason", decision.reason().name()).increment();
            audit.denied(me.userId(), me.deviceId(), "CALL_INITIATE", "user", req.calleeId().toString(), decision.reason().name());
            // 21 Dec (tester row 11): say why ("only selected contacts…"), never revealing a block.
            throw com.exiwave.privacy.CallDenial.exception(decision);
        }
        if (!calls.findLiveForUser(me.userId()).isEmpty()) throw ApiException.invalidState("You are already in a call.");
        Instant now = clock.instant();
        CallSession call = new CallSession(me.userId(), req.calleeId(), me.deviceId(), req.media(), now);
        if (!calls.findLiveForUser(req.calleeId()).isEmpty()) {
            call.end("BUSY", now);
            calls.save(call);
            metrics.counter("exiwave.calls.outcome", "reason", "BUSY").increment();
            return view(call, me.userId());
        }
        calls.save(call);
        metrics.counter("exiwave.calls.initiated", "media", req.media()).increment();
        Map<String, String> data = Map.of("callId", call.getId().toString(), "callerId", me.userId().toString(), "media", req.media());
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(req.calleeId())) {
            events.publishEvent(new DomainEvents.RealtimeFrame(req.calleeId(), d.getId(), "call.incoming", data));
        }
        if (decision.notifyAllowed()) {
            // busyToken: lets the callee's phone answer "busy" straight from the push (app closed, on a
            // normal phone call) without the person's login. It can only end THIS ringing call as BUSY.
            Map<String, String> pushData = new LinkedHashMap<>(data);
            pushData.put("busyToken", busyToken(call.getId(), req.calleeId()));
            // ringToken: lets the phone say "it's ringing" from the push (app closed). Can't end the call.
            pushData.put("ringToken", ringToken(props.security().hashPepper(), call.getId(), req.calleeId()));
            events.publishEvent(new DomainEvents.PushRequested(req.calleeId(), null, "call.incoming", "call:" + call.getId() + ":incoming",
                    pushData, true, false));
        }
        return view(call, me.userId());
    }

    @Transactional
    public CallView accept(AuthenticatedUser me, UUID callId) {
        CallSession call = live(callId);
        if (!call.getCalleeId().equals(me.userId())) throw ApiException.forbidden("Not your call.");
        if (call.getState() != CallState.RINGING) throw ApiException.invalidState("The call is no longer ringing.");
        Instant now = clock.instant();
        call.accept(me.deviceId(), now);
        calls.save(call);
        Map<String, String> data = Map.of("callId", callId.toString(), "calleeDeviceId", me.deviceId().toString());
        events.publishEvent(new DomainEvents.RealtimeFrame(call.getCallerId(), call.getCallerDeviceId(), "call.accepted", data));
        // Other callee devices stop ringing.
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId())) {
            if (!d.getId().equals(me.deviceId()))
                events.publishEvent(new DomainEvents.RealtimeFrame(me.userId(), d.getId(), "call.answered-elsewhere", data));
        }
        events.publishEvent(new DomainEvents.PushRequested(call.getCalleeId(), null, "call.cancelled", "call:" + callId + ":cancel",
                Map.of("callId", callId.toString()), true, true));
        return view(call, me.userId());
    }

    /**
     * Remote alerting: a callee device reports that it is actually ringing (incoming screen shown /
     * ringtone started). Only then does the caller's phone switch from "Calling…" to "Ringing" and
     * play ringback, so the caller never hears ringback for a phone that was never reached.
     * Idempotent: only the first report notifies the caller.
     */
    @Transactional
    public CallView ringing(AuthenticatedUser me, UUID callId) {
        CallSession call = live(callId);
        if (!call.getCalleeId().equals(me.userId())) throw ApiException.forbidden("Not your call.");
        if (call.markAlerted(clock.instant())) {
            calls.save(call);
            metrics.timer("exiwave.calls.alert_time").record(Duration.between(call.getCreatedAt(), call.getAlertedAt()));
            events.publishEvent(new DomainEvents.RealtimeFrame(call.getCallerId(), call.getCallerDeviceId(), "call.ringing",
                    Map.of("callId", callId.toString())));
        }
        return view(call, me.userId());
    }

    /** A participant opts in/out of having THEIR OWN speech captioned and translated for the other person. */
    @Transactional
    public CallView setCaptionsConsent(AuthenticatedUser me, UUID callId, boolean share) {
        CallSession call = live(callId);
        requireParticipantDevice(call, me);
        call.setCaptionsConsent(me.userId(), share);
        calls.save(call);
        audit.record(me.userId(), me.deviceId(), "CALL_CAPTIONS_CONSENT", "call", callId.toString(), "SUCCESS", share ? "share=on" : "share=off");
        metrics.counter("exiwave.calls.captions.consent", "share", String.valueOf(share)).increment();
        UUID peer = call.peerOf(me.userId());
        Map<String, String> data = Map.of("callId", callId.toString(), "userId", me.userId().toString(), "share", String.valueOf(share));
        UUID peerDevice = peer.equals(call.getCallerId()) ? call.getCallerDeviceId() : call.getCalleeDeviceId();
        if (peerDevice != null) events.publishEvent(new DomainEvents.RealtimeFrame(peer, peerDevice, "call.captions-consent", data));
        return view(call, me.userId());
    }

    /**
     * Translate a finalized caption of the OTHER participant's speech. Allowed only to a participant
     * device of a connected call, and only while the speaker has consented to captioning — so nobody
     * can push someone's words through the translation service without their agreement. The text is
     * neither stored nor logged; only latency and outcome are measured.
     */
    @Transactional(readOnly = true)
    public CaptionTranslateResult translateCaption(AuthenticatedUser me, UUID callId, CaptionTranslateRequest req,
                                                   java.util.function.Function<CaptionTranslateRequest, Optional<String>> translator) {
        rateLimiter.check("call:caption:" + me.deviceId(), 120, Duration.ofMinutes(1));
        CallSession call = live(callId);
        requireParticipantDevice(call, me);
        if (call.getState() != CallState.CONNECTED && call.getState() != CallState.ACCEPTED)
            throw ApiException.invalidState("Captions are available once the call is connected.");
        if (!call.captionsConsentOf(call.peerOf(me.userId()))) {
            metrics.counter("exiwave.calls.captions.translate", "outcome", "no_consent").increment();
            throw new ApiException(ErrorCode.PERMISSION_DENIED, "The other person has not turned on captions for their speech.");
        }
        long t0 = System.nanoTime();
        Optional<String> out;
        try { out = translator.apply(req); } catch (RuntimeException e) { out = Optional.empty(); }
        metrics.timer("exiwave.calls.captions.translate_latency").record(Duration.ofNanos(System.nanoTime() - t0));
        metrics.counter("exiwave.calls.captions.translate", "outcome", out.isPresent() ? "ok" : "unavailable").increment();
        return new CaptionTranslateResult(out.orElse(req.text()), req.to(), out.isPresent());
    }

    /** Aggregate media quality for one call leg (no content). Recorded as metrics only. */
    @Transactional(readOnly = true)
    public void reportQuality(AuthenticatedUser me, UUID callId, QualityReport r) {
        rateLimiter.check("call:quality:" + me.deviceId(), 20, Duration.ofMinutes(10));
        CallSession call = calls.findById(callId).orElseThrow(() -> ApiException.notFound("Call"));
        if (!call.isParticipant(me.userId())) throw ApiException.notFound("Call");
        String transport = r.transport() == null ? "unknown" : r.transport();
        String cand = r.candidateType() == null ? "unknown" : r.candidateType();
        String codec = r.codec() == null ? "unknown" : r.codec();
        metrics.counter("exiwave.calls.quality.reports", "transport", transport, "candidate", cand, "codec", codec).increment();
        if (r.rttMs() != null) metrics.summary("exiwave.calls.quality.rtt_ms", "transport", transport).record(r.rttMs());
        if (r.jitterMs() != null) metrics.summary("exiwave.calls.quality.jitter_ms", "transport", transport).record(r.jitterMs());
        if (r.packetLossPct() != null) metrics.summary("exiwave.calls.quality.loss_pct", "transport", transport).record(r.packetLossPct());
        if (r.bitrateKbps() != null) metrics.summary("exiwave.calls.quality.bitrate_kbps", "transport", transport).record(r.bitrateKbps());
        if (r.reconnects() != null && r.reconnects() > 0) metrics.counter("exiwave.calls.quality.reconnects", "transport", transport).increment(r.reconnects());
        if (r.setupMs() != null) metrics.timer("exiwave.calls.quality.client_setup", "transport", transport).record(Duration.ofMillis(r.setupMs()));
    }

    @Transactional
    public CallView connected(AuthenticatedUser me, UUID callId) {
        CallSession call = live(callId);
        requireParticipantDevice(call, me);
        if (call.getState() == CallState.ACCEPTED) {
            call.connected(clock.instant());
            calls.save(call);
            metrics.counter("exiwave.calls.connected").increment();
            metrics.timer("exiwave.calls.setup_time").record(Duration.between(call.getCreatedAt(), call.getConnectedAt()));
        }
        return view(call, me.userId());
    }

    @Transactional
    public CallView decline(AuthenticatedUser me, UUID callId) { return decline(me, callId, false); }

    /** busy = the callee's phone is on a normal (SIM) phone call: the caller sees "On another call". */
    @Transactional
    public CallView decline(AuthenticatedUser me, UUID callId, boolean busy) {
        CallSession call = live(callId);
        if (!call.getCalleeId().equals(me.userId())) throw ApiException.forbidden("Not your call.");
        return finish(call, declineReason(busy), me.userId());
    }

    static String declineReason(boolean busy) { return busy ? "BUSY" : "DECLINED"; }

    /** Signed per call and callee (keyed with the server's hash pepper). */
    String busyToken(UUID callId, UUID calleeId) { return busyToken(props.security().hashPepper(), callId, calleeId); }
    static String busyToken(String pepper, UUID callId, UUID calleeId) {
        return com.exiwave.common.crypto.Hashing.hmacSha256Hex(pepper, "call-busy:" + callId + ":" + calleeId);
    }
    /** Tests only (the integration test computes the token the push would carry). */
    public static String busyTokenForTest(String pepper, UUID callId, UUID calleeId) { return busyToken(pepper, callId, calleeId); }
    static boolean busyTokenMatches(String pepper, UUID callId, UUID calleeId, String token) {
        if (token == null || token.isBlank()) return false;
        return java.security.MessageDigest.isEqual(busyToken(pepper, callId, calleeId).getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * The callee's phone got the incoming-call push while on a normal phone call and the app was closed:
     * end the call as BUSY so the caller sees "On another call". No login: the token from the push is the proof.
     * Anything else (wrong token, call no longer ringing) changes nothing.
     */
    @Transactional
    public boolean busyFromPush(UUID callId, String token) {
        rateLimiter.check("call:busy:" + callId, 10, Duration.ofMinutes(5));
        if (token == null || token.isBlank()) return false;
        Optional<CallSession> found = calls.findById(callId);
        if (found.isEmpty()) return false;
        CallSession call = found.get();
        if (call.getState() != CallState.RINGING) return false;
        if (!busyTokenMatches(props.security().hashPepper(), call.getId(), call.getCalleeId(), token)) return false;
        finish(call, "BUSY", call.getCalleeId());
        return true;
    }

    static String ringToken(String pepper, UUID callId, UUID calleeId) {
        return com.exiwave.common.crypto.Hashing.hmacSha256Hex(pepper, "call-ring:" + callId + ":" + calleeId);
    }
    static boolean ringTokenMatches(String pepper, UUID callId, UUID calleeId, String token) {
        if (token == null || token.isBlank()) return false;
        byte[] t = token.getBytes(StandardCharsets.UTF_8);
        return java.security.MessageDigest.isEqual(ringToken(pepper, callId, calleeId).getBytes(StandardCharsets.UTF_8), t)
                || busyTokenMatches(pepper, callId, calleeId, token); // the busy token proves the same thing
    }

    /**
     * The callee's phone rang from the push while ExiWave was closed: the caller's screen switches from
     * "Calling" to "Ringing". No login; the signed token from the push is the proof. Never ends a call.
     */
    @Transactional
    public boolean ringingFromPush(UUID callId, String token) {
        rateLimiter.check("call:ringing:" + callId, 10, Duration.ofMinutes(5));
        if (token == null || token.isBlank()) return false;
        Optional<CallSession> found = calls.findById(callId);
        if (found.isEmpty()) return false;
        CallSession call = found.get();
        if (call.getState() != CallState.RINGING) return false;
        if (!ringTokenMatches(props.security().hashPepper(), call.getId(), call.getCalleeId(), token)) return false;
        if (call.markAlerted(clock.instant())) {
            calls.save(call);
            metrics.timer("exiwave.calls.alert_time").record(Duration.between(call.getCreatedAt(), call.getAlertedAt()));
            events.publishEvent(new DomainEvents.RealtimeFrame(call.getCallerId(), call.getCallerDeviceId(), "call.ringing",
                    Map.of("callId", callId.toString())));
        }
        return true;
    }

    /** Tests only. */
    public static String ringTokenForTest(String pepper, UUID callId, UUID calleeId) { return ringToken(pepper, callId, calleeId); }

    @Transactional
    public CallView end(AuthenticatedUser me, UUID callId) {
        CallSession call = live(callId);
        if (!call.isParticipant(me.userId())) throw ApiException.forbidden("Not your call.");
        String reason = call.getState() == CallState.RINGING && call.getCallerId().equals(me.userId()) ? "CANCELLED" : "COMPLETED";
        return finish(call, reason, me.userId());
    }

    private CallView finish(CallSession call, String reason, UUID actor) {
        Instant now = clock.instant();
        boolean wasRinging = call.getState() == CallState.RINGING;
        call.end(reason, now);
        calls.save(call);
        metrics.counter("exiwave.calls.outcome", "reason", reason).increment();
        Map<String, String> data = Map.of("callId", call.getId().toString(), "reason", reason);
        for (UUID userId : List.of(call.getCallerId(), call.getCalleeId())) {
            for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(userId)) {
                events.publishEvent(new DomainEvents.RealtimeFrame(userId, d.getId(), "call.ended", data));
            }
        }
        if (wasRinging) {
            // Stop the ringing push on the callee's devices; record a missed call when the caller gave up or it timed out.
            events.publishEvent(new DomainEvents.PushRequested(call.getCalleeId(), null, "call.cancelled", "call:" + call.getId() + ":cancel",
                    Map.of("callId", call.getId().toString()), true, true));
            if ("CANCELLED".equals(reason) || "TIMEOUT".equals(reason)) {
                events.publishEvent(new DomainEvents.PushRequested(call.getCalleeId(), null, "call.missed", "call:" + call.getId() + ":missed",
                        Map.of("callId", call.getId().toString(), "callerId", call.getCallerId().toString(), "media", String.valueOf(call.getMedia())), false, false));
            }
        }
        return view(call, actor);
    }

    // ------------------------------------------------------------------ signalling

    /** Relays an opaque signal to the peer's device(s). Only the two participants' devices may send. */
    @Transactional
    public void signal(AuthenticatedUser me, UUID callId, Signal signal) {
        rateLimiter.check("call:signal:" + me.deviceId(), 600, Duration.ofMinutes(1));
        CallSession call = live(callId);
        requireParticipantDevice(call, me);
        UUID peer = call.peerOf(me.userId());
        Map<String, String> data = Map.of("callId", callId.toString(), "kind", signal.kind(), "payload", signal.payload(),
                "fromDeviceId", me.deviceId().toString());
        UUID peerDevice = peer.equals(call.getCallerId()) ? call.getCallerDeviceId() : call.getCalleeDeviceId();
        if (peerDevice != null) {
            events.publishEvent(new DomainEvents.RealtimeFrame(peer, peerDevice, "call.signal", data));
        } else {
            // Callee has not accepted yet (early media/ICE): fan out to every callee device.
            for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(peer)) {
                events.publishEvent(new DomainEvents.RealtimeFrame(peer, d.getId(), "call.signal", data));
            }
        }
        if ("screen-share".equals(signal.kind())) {
            calls.findById(callId).ifPresent(c -> { c.setScreenShare("on".equalsIgnoreCase(signal.payload().trim())); calls.save(c); });
        }
        metrics.counter("exiwave.calls.signals", "kind", signal.kind()).increment();
    }

    private void requireParticipantDevice(CallSession call, AuthenticatedUser me) {
        boolean ok = (call.getCallerId().equals(me.userId()) && call.getCallerDeviceId().equals(me.deviceId()))
                || (call.getCalleeId().equals(me.userId()) && (call.getCalleeDeviceId() == null || call.getCalleeDeviceId().equals(me.deviceId())));
        if (!ok) throw ApiException.forbidden("This device is not part of the call.");
    }

    // ------------------------------------------------------------------ ICE

    /** STUN plus short-lived TURN credentials (coturn REST API scheme). Relay bandwidth is a separate cost. */
    public IceConfig iceConfig(AuthenticatedUser me) {
        List<IceServer> servers = new ArrayList<>();
        if (props.calls().stunUris() != null && !props.calls().stunUris().isEmpty()) {
            servers.add(new IceServer(props.calls().stunUris(), null, null));
        }
        var turn = props.calls().turn();
        Instant expires = clock.instant().plus(turn.credentialTtl());
        if (turn.uris() != null && !turn.uris().isEmpty()) {
            if (turn.sharedSecret() != null && !turn.sharedSecret().isBlank()) {
                String username = expires.getEpochSecond() + ":" + me.userId();
                servers.add(new IceServer(turn.uris(), username, turnCredential(turn.sharedSecret(), username)));
            } else if (turn.username() != null && !turn.username().isBlank() && turn.credential() != null) {
                servers.add(new IceServer(turn.uris(), turn.username(), turn.credential()));
            }
        }
        return new IceConfig(servers, expires, livekitEnabled() ? "livekit" : "p2p");
    }

    static String turnCredential(String secret, String username) {
        try {
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
            return Base64.getEncoder().encodeToString(mac.doFinal(username.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    // ------------------------------------------------------------------ LiveKit

    public boolean livekitEnabled() { return props.calls().livekit() != null && props.calls().livekit().enabled(); }

    /**
     * Mint a LiveKit access token for a participant of an active call. Room = the call id, so a token
     * can't be reused for any other call; identity = userId so the other side can label the track.
     * LiveKit tokens are plain HS256 JWTs: iss = API key, sub = identity, "video" grant.
     */
    @Transactional(readOnly = true)
    public LiveKitAccess livekitAccess(AuthenticatedUser me, UUID callId) {
        if (!livekitEnabled()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "Calls are not available right now.");
        CallSession c = calls.findById(callId).orElseThrow(() -> ApiException.notFound("Call"));
        if (!c.isParticipant(me.userId())) throw ApiException.notFound("Call");
        if (c.getState() == CallState.ENDED) throw ApiException.invalidState("This call has ended.");
        return mintLiveKit("call-" + c.getId(), me.userId().toString());
    }

    /** Diagnostics: a token for a room only this user can be in (`selftest-<userId>`), 5-minute TTL. */
    public LiveKitAccess livekitSelfTest(AuthenticatedUser me) {
        rateLimiter.check("lk:selftest:" + me.userId(), 10, Duration.ofMinutes(10));
        LiveKitAccess a = mintLiveKit("selftest-" + me.userId(), me.userId().toString());
        return a;
    }

    /** Mint a LiveKit access token scoped to one room. Used for 1:1 calls and group calls alike. */
    public LiveKitAccess mintLiveKit(String room, String identity) {
        // Explicit so screen sharing (video + its audio) keeps working even if the server defaults ever narrow.
        return mintLiveKit(room, identity, ALL_SOURCES);
    }

    static final List<String> ALL_SOURCES = List.of("camera", "microphone", "screen_share", "screen_share_audio");
    /** Drop-in voice chats: the participant may publish their microphone only (no camera, no screen). */
    public static final List<String> AUDIO_ONLY = List.of("microphone");

    /** Mint a LiveKit access token scoped to one room that may publish only the given track sources. */
    public LiveKitAccess mintLiveKit(String room, String identity, List<String> publishSources) {
        if (!livekitEnabled()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "Calls are not available right now.");
        return buildLiveKitAccess(props.calls().livekit(), clock.instant(), room, identity, publishSources);
    }

    /** Pure token construction (package-private for tests). */
    static LiveKitAccess buildLiveKitAccess(ExiWaveProperties.Calls.LiveKit lk, Instant now, String room, String identity, List<String> publishSources) {
        Instant exp = now.plus(lk.tokenTtl() == null ? Duration.ofHours(2) : lk.tokenTtl());
        Map<String, Object> grant = new LinkedHashMap<>();
        grant.put("roomJoin", true);
        grant.put("room", room);
        grant.put("canPublish", true);
        grant.put("canSubscribe", true);
        grant.put("canPublishData", true);
        grant.put("canPublishSources", List.copyOf(publishSources));
        String token = io.jsonwebtoken.Jwts.builder()
                .issuer(lk.apiKey())
                .subject(identity)
                .issuedAt(java.util.Date.from(now))
                .notBefore(java.util.Date.from(now.minusSeconds(30)))
                .expiration(java.util.Date.from(exp))
                .claim("name", identity)
                .claim("video", grant)
                .signWith(io.jsonwebtoken.security.Keys.hmacShaKeyFor(lk.apiSecret().getBytes(StandardCharsets.UTF_8)), io.jsonwebtoken.Jwts.SIG.HS256)
                .compact();
        return new LiveKitAccess(lk.url(), room, token, identity, exp);
    }

    // ------------------------------------------------------------------ queries and maintenance

    @Transactional(readOnly = true)
    public CallView get(AuthenticatedUser me, UUID callId) {
        CallSession c = calls.findById(callId).orElseThrow(() -> ApiException.notFound("Call"));
        if (!c.isParticipant(me.userId())) throw ApiException.notFound("Call");
        return view(c, me.userId());
    }

    @Transactional(readOnly = true)
    public PageResponse<CallView> history(AuthenticatedUser me, int page, int size) {
        return PageResponse.from(calls.history(me.userId(), PageRequest.of(page, Math.min(size, 100))), c -> view(c, me.userId()));
    }

    @Transactional(readOnly = true)
    public Optional<CallView> current(AuthenticatedUser me) {
        return calls.findLiveForUser(me.userId()).stream().findFirst().map(c -> view(c, me.userId()));
    }

    /** Timeouts for abandoned calls and incomplete signalling sessions. */
    @Transactional
    public int sweep(int batch) {
        Instant now = clock.instant();
        int n = 0;
        for (CallSession c : calls.findStale(CallState.RINGING, now.minus(props.calls().ringTimeout()), PageRequest.of(0, batch))) {
            finish(c, "TIMEOUT", c.getCallerId()); n++;
        }
        for (CallSession c : calls.findStuckInSetup(now.minus(props.calls().setupTimeout()), PageRequest.of(0, batch))) {
            finish(c, "FAILED", c.getCallerId()); n++;
        }
        for (CallSession c : calls.findOverMaxDuration(now.minus(props.calls().maxDuration()), PageRequest.of(0, batch))) {
            finish(c, "MAX_DURATION", c.getCallerId()); n++;
        }
        return n;
    }

    private CallSession live(UUID callId) {
        CallSession c = calls.findById(callId).orElseThrow(() -> ApiException.notFound("Call"));
        if (!c.isLive()) throw ApiException.invalidState("The call has ended.");
        return c;
    }

    private static CallView view(CallSession c, UUID viewer) {
        return new CallView(c.getId(), c.getCallerId(), c.getCalleeId(), c.getMedia(), c.isScreenShare(), c.getState(), c.getEndReason(),
                c.getCreatedAt(), c.getAcceptedAt(), c.getConnectedAt(), c.getEndedAt(), c.getCallerId().equals(viewer),
                c.getAlertedAt(), c.captionsConsentOf(viewer), c.isParticipant(viewer) && c.captionsConsentOf(c.peerOf(viewer)));
    }

    @Override
    public String domain() { return "calls"; }

    @Override
    public void eraseUserData(UUID userId) {
        calls.deleteAllInvolving(userId);
    }
}
