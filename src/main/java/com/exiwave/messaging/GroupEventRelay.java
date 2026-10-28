package com.exiwave.messaging;

import com.exiwave.common.events.DomainEvents;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/** Turns group membership/settings events into queued, multi-device "group-event" system envelopes. */
@Component
public class GroupEventRelay {
    private final MessagingService messaging;

    public GroupEventRelay(MessagingService messaging) {
        this.messaging = messaging;
    }

    // AFTER_COMMIT runs when the business transaction is already committed; without a NEW transaction the
    // queued "group-event" envelopes were never committed, so offline devices missed membership/settings changes.
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void on(DomainEvents.GroupEvent e) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("groupId", e.groupId().toString());
        payload.put("event", e.type());
        payload.put("actorId", e.actorId() == null ? null : e.actorId().toString());
        payload.put("subjectId", e.subjectId() == null ? null : e.subjectId().toString());
        for (UUID member : e.memberIds()) messaging.sendSystem(member, "group-event", payload, "group.event");
    }
}
