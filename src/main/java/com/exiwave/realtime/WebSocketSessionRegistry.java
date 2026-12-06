package com.exiwave.realtime;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * H-02: the raw {@link WebSocketSession} behind each STOMP connection on this instance, keyed by the
 * same session id {@code SimpMessageHeaderAccessor} uses. Spring's STOMP support has no built-in way to
 * force-close one session from server-side application code — the broker only lets you send frames to
 * it — so this registry (populated by a decorator added in {@link WebSocketConfig}) is what lets
 * {@link RealtimeRouter} actually drop the transport when a session is revoked, instead of merely
 * stopping future messages to it.
 */
@Component
public class WebSocketSessionRegistry {
    private static final Logger log = LoggerFactory.getLogger(WebSocketSessionRegistry.class);
    private final Map<String, WebSocketSession> sessions = new ConcurrentHashMap<>();

    void register(WebSocketSession session) {
        sessions.put(session.getId(), session);
    }

    void unregister(String sessionId) {
        sessions.remove(sessionId);
    }

    /** Closes the transport if it is still open on this instance. No-op (not an error) if it already left. */
    public void close(String sessionId, String reason) {
        WebSocketSession session = sessions.get(sessionId);
        if (session == null) return;
        try {
            if (session.isOpen()) session.close(CloseStatus.POLICY_VIOLATION.withReason(trim(reason)));
        } catch (Exception e) {
            log.debug("closing revoked websocket session {} failed (likely already closing): {}", sessionId, e.toString());
        } finally {
            sessions.remove(sessionId);
        }
    }

    private static String trim(String reason) {
        if (reason == null) return "revoked";
        // CloseStatus reason phrases are limited to 123 UTF-8 bytes by the WebSocket protocol.
        return reason.length() > 100 ? reason.substring(0, 100) : reason;
    }
}
