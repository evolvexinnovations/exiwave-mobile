package com.exiwave.calls;

import com.exiwave.calls.dto.CallDtos;
import com.exiwave.common.security.AuthenticatedUser;
import jakarta.validation.Valid;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Controller;

import java.security.Principal;
import java.util.UUID;

/** Same signalling authorization over STOMP: {@code /app/calls/{callId}/signal}. */
@Controller
public class CallSignalStompController {
    private final CallService calls;

    public CallSignalStompController(CallService calls) {
        this.calls = calls;
    }

    @MessageMapping("/calls/{callId}/signal")
    public void signal(@DestinationVariable UUID callId, @Payload @Valid CallDtos.Signal signal, Principal principal) {
        if (!(principal instanceof AuthenticatedUser me)) throw new IllegalArgumentException("Authentication is required.");
        calls.signal(me, callId, signal);
    }
}
