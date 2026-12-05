package com.exiwave.messaging;

import com.exiwave.common.events.DomainEvents;
import org.springframework.stereotype.Component;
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

    // Runs inside the group change's own transaction (joins it): the "group-event" envelopes commit together with the
    // change, or not at all. It used to be AFTER_COMMIT + REQUIRES_NEW, which needed a second DB connection while the
    // request still held its first; with more simultaneous group changes than half the pool, every request waited for
    // a connection and failed (load test: 40 owners creating groups at once → 75 % HTTP 500, p95 30 s).
    @org.springframework.context.event.EventListener
    @Transactional
    public void on(DomainEvents.GroupEvent e) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("groupId", e.groupId().toString());
        payload.put("event", e.type());
        payload.put("actorId", e.actorId() == null ? null : e.actorId().toString());
        payload.put("subjectId", e.subjectId() == null ? null : e.subjectId().toString());
        if (e.detail() != null && !e.detail().isEmpty()) payload.put("detail", e.detail());
        for (UUID member : e.memberIds()) messaging.sendSystem(member, "group-event", payload, "group.event");
    }
}
