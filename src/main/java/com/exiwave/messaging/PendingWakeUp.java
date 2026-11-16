package com.exiwave.messaging;

import com.exiwave.common.events.DomainEvents;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * When a device's socket closes with chat envelopes still waiting for it, send it the silent {@code message.sync}
 * wake-up. Those envelopes arrived while the server counted the device as online (so it only got the realtime frame,
 * no push), but the app may already have been frozen in the background and never handled the frame — without this,
 * the sender's tick stayed single until the app was next opened.
 * <p>
 * Data only (shown "0", no banner); deduplicated per oldest waiting delivery, so repeated disconnects with the same
 * backlog don't push again. Receipts alone don't wake a phone.
 */
@Component
public class PendingWakeUp {
    static final int SCAN = 50;

    private final MessagingRepositories.Deliveries deliveries;
    private final MessagingRepositories.Envelopes envelopes;
    private final ApplicationEventPublisher events;

    public PendingWakeUp(MessagingRepositories.Deliveries deliveries, MessagingRepositories.Envelopes envelopes, ApplicationEventPublisher events) {
        this.deliveries = deliveries;
        this.envelopes = envelopes;
        this.events = events;
    }

    @Async("backgroundExecutor")
    @EventListener
    public void onDisconnected(DomainEvents.DeviceDisconnected e) {
        List<MessageDelivery> pending = deliveries.findPendingForDevice(e.deviceId(), PageRequest.of(0, SCAN));
        for (MessageDelivery d : pending) {
            Optional<MessageEnvelope> env = envelopes.findById(d.getEnvelopeId());
            if (env.isEmpty() || !wakesUp(env.get().getContentType())) continue;
            events.publishEvent(wakeUp(e, d, env.get()));
            return;
        }
    }

    /** Receipts are bookkeeping for the sender's ticks; they're fetched with the next real sync. */
    static boolean wakesUp(String contentType) {
        return !MessagingService.RECEIPT.equals(contentType);
    }

    static DomainEvents.PushRequested wakeUp(DomainEvents.DeviceDisconnected e, MessageDelivery d, MessageEnvelope env) {
        return new DomainEvents.PushRequested(e.userId(), e.deviceId(), MessagingService.SILENT_SYNC_PUSH, "msync:" + d.getId(),
                Map.of("envelopeId", env.getId().toString(), "senderId", env.getSenderId().toString(),
                        "conversationType", env.getConversationType(), "groupId", env.getGroupId() == null ? "" : env.getGroupId().toString()),
                true, false);
    }
}
