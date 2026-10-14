package com.exiwave.realtime;

import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.security.JwtService;
import com.exiwave.common.security.TokenRevocationCheck;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;

import java.util.Optional;

/**
 * Authenticates CONNECT frames with the same bearer token + revocation check as REST, enforces the
 * per-user connection quota, and restricts SUBSCRIBE to the caller's own event queue so no session
 * can listen on another user's destinations.
 */
@Component
public class StompAuthInterceptor implements ChannelInterceptor {
    public static final String EVENTS_QUEUE = "/user/queue/events";

    private final JwtService jwt;
    private final TokenRevocationCheck revocation;
    private final PresenceService presence;
    private final MeterRegistry metrics;

    public StompAuthInterceptor(JwtService jwt, TokenRevocationCheck revocation, PresenceService presence, MeterRegistry metrics) {
        this.jwt = jwt;
        this.revocation = revocation;
        this.presence = presence;
        this.metrics = metrics;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) return message;
        switch (accessor.getCommand()) {
            case CONNECT -> {
                String header = accessor.getFirstNativeHeader("Authorization");
                if (header == null || !header.startsWith("Bearer ")) throw deny("Authentication is required.");
                Optional<AuthenticatedUser> user = jwt.parse(header.substring(7).trim());
                if (user.isEmpty() || !revocation.isActive(user.get().userId(), user.get().sessionId(), user.get().deviceId())) {
                    metrics.counter("exiwave.realtime.connect_rejected", "reason", "auth").increment();
                    throw deny("Your session is no longer valid.");
                }
                if (!presence.tryReserveConnection(user.get().userId())) {
                    metrics.counter("exiwave.realtime.connect_rejected", "reason", "quota").increment();
                    throw deny("Too many connections for this account.");
                }
                accessor.setUser(user.get());
            }
            case SUBSCRIBE -> {
                String dest = accessor.getDestination();
                if (dest == null || !dest.equals(EVENTS_QUEUE)) throw deny("Subscription not allowed.");
                if (!(accessor.getUser() instanceof AuthenticatedUser)) throw deny("Authentication is required.");
            }
            case SEND -> {
                if (!(accessor.getUser() instanceof AuthenticatedUser)) throw deny("Authentication is required.");
                String dest = accessor.getDestination();
                if (dest == null || !dest.startsWith("/app/")) throw deny("Destination not allowed.");
            }
            default -> {}
        }
        return message;
    }

    private static IllegalArgumentException deny(String message) {
        // Spring reports this to the client as an ERROR frame and closes the session.
        return new IllegalArgumentException(message);
    }
}
