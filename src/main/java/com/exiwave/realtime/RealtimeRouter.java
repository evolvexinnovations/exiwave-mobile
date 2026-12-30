package com.exiwave.realtime;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.security.AuthenticatedUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.data.redis.connection.MessageListener;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Delivers {@link DomainEvents.RealtimeFrame}s to the right socket on the right instance.
 * Local sockets are addressed by STOMP session id; a device connected to another ECS task is
 * reached by publishing to that task's Redis channel ({@code rt:inst:<id>}), found via presence.
 * Offline devices get nothing here — their data waits in the delivery queue and, if allowed, a push.
 */
@Component
public class RealtimeRouter {
    private static final Logger log = LoggerFactory.getLogger(RealtimeRouter.class);

    private final SimpMessagingTemplate template;
    private final PresenceService presence;
    private final StringRedisTemplate redis;
    private final RedisMessageListenerContainer container;
    private final ObjectMapper mapper;
    private final MeterRegistry metrics;
    private final org.springframework.context.ApplicationEventPublisher events;
    private final WebSocketSessionRegistry wsSessions;
    /** deviceId -> STOMP session id for sockets on this instance. */
    private final Map<UUID, String> localSessions = new ConcurrentHashMap<>();
    private final Map<String, AuthenticatedUser> sessionUsers = new ConcurrentHashMap<>();
    private final AtomicInteger connections = new AtomicInteger();
    /** Frame.type used to ask an instance to drop a session (H-02), instead of delivering a payload. */
    static final String REVOKE_FRAME_TYPE = "__session_revoked__";

    public RealtimeRouter(SimpMessagingTemplate template, PresenceService presence, StringRedisTemplate redis,
                          RedisMessageListenerContainer container, ObjectMapper mapper, MeterRegistry metrics,
                          org.springframework.context.ApplicationEventPublisher events, WebSocketSessionRegistry wsSessions) {
        this.events = events;
        this.template = template;
        this.presence = presence;
        this.redis = redis;
        this.container = container;
        this.mapper = mapper;
        this.metrics = metrics;
        this.wsSessions = wsSessions;
        metrics.gauge("exiwave.realtime.connections", connections);
    }

    @PostConstruct
    void subscribe() {
        MessageListener listener = (message, pattern) -> {
            try {
                Frame f = mapper.readValue(new String(message.getBody(), StandardCharsets.UTF_8), Frame.class);
                if (REVOKE_FRAME_TYPE.equals(f.type())) revokeLocal(f.deviceId(), f.sessionId(), f.data() == null ? null : String.valueOf(f.data()));
                else deliverLocal(f);
            } catch (Exception e) {
                log.warn("bad cross-instance frame", e);
            }
        };
        container.addMessageListener(listener, new ChannelTopic(channelFor(presence.instanceId())));
    }

    public record Frame(UUID userId, UUID deviceId, String type, Object data, Instant ts, UUID sessionId) {
        public Frame(UUID userId, UUID deviceId, String type, Object data, Instant ts) { this(userId, deviceId, type, data, ts, null); }
    }

    // ------------------------------------------------------------------ outbound

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onFrame(DomainEvents.RealtimeFrame e) {
        send(new Frame(e.userId(), e.deviceId(), e.type(), e.payload(), Instant.now()));
    }

    public void send(Frame frame) {
        if (frame.deviceId() != null && localSessions.containsKey(frame.deviceId())) {
            deliverLocal(frame);
            return;
        }
        String instance = frame.deviceId() == null ? null : presence.instanceFor(frame.deviceId());
        if (instance == null) {
            metrics.counter("exiwave.realtime.frames", "route", "offline").increment();
            return;
        }
        if (instance.equals(presence.instanceId())) {
            deliverLocal(frame);
            return;
        }
        try {
            redis.convertAndSend(channelFor(instance), mapper.writeValueAsString(frame));
            metrics.counter("exiwave.realtime.frames", "route", "remote").increment();
        } catch (Exception e) {
            metrics.counter("exiwave.realtime.frames", "route", "remote_failed").increment();
            log.warn("cross-instance publish failed for device {}: {}", frame.deviceId(), e.getClass().getSimpleName());
        }
    }

    // ------------------------------------------------------------------ revocation (H-02)

    /**
     * A session was revoked (logout, "log out this session", refresh-token theft, device revocation,
     * account suspension/deletion) — close its socket now instead of leaving it to keep receiving frames
     * until it happens to disconnect on its own. Fires after commit, like {@link #onFrame}, so it never
     * races the transaction that recorded the revocation.
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onSessionRevoked(DomainEvents.SessionRevoked e) {
        if (localSessions.containsKey(e.deviceId())) {
            revokeLocal(e.deviceId(), e.sessionId(), e.reason());
            return;
        }
        String instance = presence.instanceFor(e.deviceId());
        if (instance == null || instance.equals(presence.instanceId())) return; // not connected anywhere right now
        try {
            redis.convertAndSend(channelFor(instance),
                    mapper.writeValueAsString(new Frame(e.userId(), e.deviceId(), REVOKE_FRAME_TYPE, e.reason(), Instant.now(), e.sessionId())));
        } catch (Exception ex) {
            log.warn("cross-instance revoke publish failed for device {}: {}", e.deviceId(), ex.getClass().getSimpleName());
        }
    }

    /**
     * Only closes the connection if it still belongs to the revoked session: a device may have reconnected
     * with a brand-new (still valid) session between the revocation and this check, and that one must be
     * left alone.
     */
    private void revokeLocal(UUID deviceId, UUID expectedSessionId, String reason) {
        String stompSessionId = localSessions.get(deviceId);
        if (stompSessionId == null) return;
        AuthenticatedUser connected = sessionUsers.get(stompSessionId);
        if (connected == null || !connected.sessionId().equals(expectedSessionId)) return;
        wsSessions.close(stompSessionId, reason == null ? "Your session is no longer valid." : reason);
        // afterConnectionClosed() -> SessionDisconnectEvent -> onDisconnected() below cleans up localSessions
        // and sessionUsers; closing here is enough even if that race leaves a late frame routed as "stale".
    }

    private void deliverLocal(Frame frame) {
        String sessionId = frame.deviceId() == null ? null : localSessions.get(frame.deviceId());
        if (sessionId == null) {
            metrics.counter("exiwave.realtime.frames", "route", "stale").increment();
            return;
        }
        SimpMessageHeaderAccessor h = SimpMessageHeaderAccessor.create();
        h.setSessionId(sessionId);
        h.setLeaveMutable(true);
        template.convertAndSendToUser(frame.userId().toString(), "/queue/events",
                Map.of("type", frame.type(), "data", frame.data() == null ? Map.of() : frame.data(), "ts", frame.ts().toString()),
                h.getMessageHeaders());
        metrics.counter("exiwave.realtime.frames", "route", "local").increment();
    }

    // ------------------------------------------------------------------ session lifecycle

    @EventListener
    public void onConnected(SessionConnectedEvent event) {
        SimpMessageHeaderAccessor h = SimpMessageHeaderAccessor.wrap(event.getMessage());
        if (event.getUser() instanceof AuthenticatedUser u && h.getSessionId() != null) {
            String previous = localSessions.put(u.deviceId(), h.getSessionId());
            if (previous != null) sessionUsers.remove(previous);
            sessionUsers.put(h.getSessionId(), u);
            connections.set(sessionUsers.size());
            presence.markOnline(u.userId(), u.deviceId());
            presence.markBackground(u.deviceId(), false); // the phone connects when its app opens
        }
    }

    @EventListener
    public void onDisconnected(SessionDisconnectEvent event) {
        AuthenticatedUser u = sessionUsers.remove(event.getSessionId());
        if (u != null) {
            localSessions.remove(u.deviceId(), event.getSessionId());
            connections.set(sessionUsers.size());
            presence.releaseConnection(u.userId());
            if (!localSessions.containsKey(u.deviceId())) {
                presence.markOffline(u.userId(), u.deviceId());
                // Messages that reached this device while its socket was open but the app was frozen still wait for it.
                events.publishEvent(new DomainEvents.DeviceDisconnected(u.userId(), u.deviceId()));
            }
        }
    }

    /** Heartbeat from the client keeps presence alive; also refreshed by the broker heartbeat timer. */
    public void heartbeat(AuthenticatedUser u) {
        presence.refresh(u.userId(), u.deviceId());
    }

    /** 30 Dec: the app left the screen ("background") or came back ("active"); see PresenceService.markBackground. */
    public void appState(AuthenticatedUser u, String state) {
        if ("background".equals(state)) presence.markBackground(u.deviceId(), true);
        else if ("active".equals(state)) presence.markBackground(u.deviceId(), false);
    }

    void refreshPresence() {
        sessionUsers.values().forEach(u -> presence.refresh(u.userId(), u.deviceId()));
    }

    public boolean isLocallyConnected(UUID deviceId) {
        return localSessions.containsKey(deviceId);
    }

    /** Graceful shutdown: presence entries for this instance are dropped so routing stops targeting it. */
    @jakarta.annotation.PreDestroy
    void drain() {
        sessionUsers.values().forEach(u -> presence.markOffline(u.userId(), u.deviceId()));
        log.info("realtime drained {} sessions", sessionUsers.size());
    }

    static String channelFor(String instanceId) {
        return "rt:inst:" + instanceId;
    }
}
