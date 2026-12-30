package com.exiwave.realtime;

import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.messaging.MessagingService;
import com.exiwave.messaging.dto.MessagingDtos;
import jakarta.validation.Valid;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Controller;

import java.security.Principal;

/**
 * Inbound STOMP application messages. Every handler re-derives the user from the authenticated
 * principal; nothing in the frame body is trusted for identity.
 */
@Controller
public class RealtimeController {
    private final RealtimeRouter router;
    private final MessagingService messaging;
    private final TypingService typing;

    public RealtimeController(RealtimeRouter router, MessagingService messaging, TypingService typing) {
        this.router = router;
        this.messaging = messaging;
        this.typing = typing;
    }

    /** Ephemeral typing / recording indicator; all policy checks happen in {@link TypingService}. */
    @MessageMapping("/typing")
    public void typing(@Payload @Valid TypingService.TypingRequest req, Principal principal) {
        typing.relay(user(principal), req);
    }

    @MessageMapping("/presence/ping")
    public void ping(Principal principal) {
        router.heartbeat(user(principal));
    }

    /** 30 Dec: {"state":"background"|"active"} - the phone's app left the screen or came back (notifications). */
    public record AppStateRequest(String state) {}

    @MessageMapping("/presence/app-state")
    public void appState(@Payload AppStateRequest req, Principal principal) {
        router.appState(user(principal), req == null ? null : req.state());
    }

    /** Delivery acknowledgements over the socket (same semantics as POST /api/v1/messages/ack). */
    @MessageMapping("/messages/ack")
    public void ack(@Payload @Valid MessagingDtos.AckRequest req, Principal principal) {
        messaging.ack(user(principal), req);
    }

    static AuthenticatedUser user(Principal p) {
        if (p instanceof AuthenticatedUser u) return u;
        throw new IllegalArgumentException("Authentication is required.");
    }
}
