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
    private String pepper = "";

    public PendingWakeUp(MessagingRepositories.Deliveries deliveries, MessagingRepositories.Envelopes envelopes, ApplicationEventPublisher events) {
        this.deliveries = deliveries;
        this.envelopes = envelopes;
        this.events = events;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setProps(com.exiwave.common.config.ExiWaveProperties props) { if (props != null) this.pepper = props.security().hashPepper(); }

    @Async("backgroundExecutor")
    @EventListener
    public void onDisconnected(DomainEvents.DeviceDisconnected e) {
        List<MessageDelivery> pending = deliveries.findPendingForDevice(e.deviceId(), PageRequest.of(0, SCAN));
        for (MessageDelivery d : pending) {
            Optional<MessageEnvelope> env = envelopes.findById(d.getEnvelopeId());
            if (env.isEmpty() || !wakesUp(env.get().getContentType())) continue;
            events.publishEvent(wakeUp(e, d, env.get(), pepper));
            return;
        }
    }

    /** Receipts are bookkeeping for the sender's ticks; they're fetched with the next real sync. */
    static boolean wakesUp(String contentType) {
        return !MessagingService.RECEIPT.equals(contentType);
    }

    static DomainEvents.PushRequested wakeUp(DomainEvents.DeviceDisconnected e, MessageDelivery d, MessageEnvelope env) {
        return wakeUp(e, d, env, "");
    }

    /** With the pepper, the wake-up also carries the delivery's ack token (TC-290: the phone confirms from the push). */
    static DomainEvents.PushRequested wakeUp(DomainEvents.DeviceDisconnected e, MessageDelivery d, MessageEnvelope env, String pepper) {
        Map<String, String> data = new java.util.LinkedHashMap<>();
        data.put("envelopeId", env.getId().toString());
        data.put("senderId", env.getSenderId().toString());
        data.put("conversationType", env.getConversationType());
        data.put("groupId", env.getGroupId() == null ? "" : env.getGroupId().toString());
        if (pepper != null && !pepper.isBlank()) {
            data.put("deliveryId", d.getId().toString());
            data.put("ackToken", MessagingService.deliveryAckToken(pepper, d.getId()));
        }
        return new DomainEvents.PushRequested(e.userId(), e.deviceId(), MessagingService.SILENT_SYNC_PUSH, "msync:" + d.getId(), data, true, false);
    }
}
