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

    public RealtimeController(RealtimeRouter router, MessagingService messaging) {
        this.router = router;
        this.messaging = messaging;
    }

    @MessageMapping("/presence/ping")
    public void ping(Principal principal) {
        router.heartbeat(user(principal));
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
