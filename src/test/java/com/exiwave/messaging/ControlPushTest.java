package com.exiwave.messaging;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.notifications.push.ExpoPushProvider;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Pageable;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/**
 * Control envelopes (reaction, edit, delete, …) only get the silent wake-up, never a "New message" banner; and a
 * device whose socket closes with chat envelopes still waiting gets one silent wake-up.
 */
class ControlPushTest {
    @Test
    void everyAppControlTypeIsSilent() {
        for (String t : List.of("reaction", "edit", "delete", "timer", "vote", "resend", "pin", "liveloc", "rsvp", "event-update", "keep", "chatprivacy", "wallpaper", "media-request", "media-reply")) {
            assertThat(MessagingService.pushTypeFor(t)).as(t).isEqualTo(ExpoPushProvider.SILENT_SYNC_TYPE);
        }
        assertThat(MessagingService.CONTROL_CONTENT_TYPES).hasSize(15);
    }

    @Test
    void realMessagesStillGetTheBanner() {
        for (String t : new String[]{"text", "media", "poll", "location", "contact", "deleted", "pinned", null}) {
            assertThat(MessagingService.pushTypeFor(t)).as(String.valueOf(t)).isEqualTo("message.new");
        }
    }

    @Test
    void silentTypeMatchesTheProvider() {
        assertThat(MessagingService.SILENT_SYNC_PUSH).isEqualTo(ExpoPushProvider.SILENT_SYNC_TYPE);
    }

    private static MessageEnvelope env(String contentType, UUID group) {
        Instant now = Instant.parse("2026-11-16T10:00:00Z");
        return new MessageEnvelope(UUID.randomUUID(), UUID.randomUUID(), "c", group == null ? "DIRECT" : "GROUP", null, group, contentType, null,
                new byte[]{1}, 1L, now, now.plusSeconds(3600));
    }

    @Test
    void disconnectWithWaitingMessage_sendsOneSilentWakeUpForThatDevice() {
        var deliveries = mock(MessagingRepositories.Deliveries.class);
        var envelopes = mock(MessagingRepositories.Envelopes.class);
        var events = mock(ApplicationEventPublisher.class);
        UUID user = UUID.randomUUID(), device = UUID.randomUUID(), group = UUID.randomUUID();
        MessageEnvelope receipt = env("receipt", null), msg = env("text", group);
        Instant now = Instant.now();
        MessageDelivery dReceipt = new MessageDelivery(receipt.getId(), user, device, null, now, now.plusSeconds(60));
        MessageDelivery dMsg = new MessageDelivery(msg.getId(), user, device, null, now, now.plusSeconds(60));
        when(deliveries.findPendingForDevice(eq(device), any(Pageable.class))).thenReturn(List.of(dReceipt, dMsg));
        when(envelopes.findById(receipt.getId())).thenReturn(Optional.of(receipt));
        when(envelopes.findById(msg.getId())).thenReturn(Optional.of(msg));

        new PendingWakeUp(deliveries, envelopes, events).onDisconnected(new DomainEvents.DeviceDisconnected(user, device));

        verify(events).publishEvent(new DomainEvents.PushRequested(user, device, "message.sync", "msync:" + dMsg.getId(),
                Map.of("envelopeId", msg.getId().toString(), "senderId", msg.getSenderId().toString(), "conversationType", "GROUP", "groupId", group.toString()),
                true, false));
        verifyNoMoreInteractions(events);
    }

    @Test
    void disconnectWithNothingOrOnlyReceiptsWaiting_sendsNothing() {
        var deliveries = mock(MessagingRepositories.Deliveries.class);
        var envelopes = mock(MessagingRepositories.Envelopes.class);
        var events = mock(ApplicationEventPublisher.class);
        UUID user = UUID.randomUUID(), device = UUID.randomUUID();
        var w = new PendingWakeUp(deliveries, envelopes, events);
        when(deliveries.findPendingForDevice(eq(device), any(Pageable.class))).thenReturn(List.of());
        w.onDisconnected(new DomainEvents.DeviceDisconnected(user, device));
        MessageEnvelope receipt = env("receipt", null);
        when(deliveries.findPendingForDevice(eq(device), any(Pageable.class)))
                .thenReturn(List.of(new MessageDelivery(receipt.getId(), user, device, null, Instant.now(), Instant.now().plusSeconds(60))));
        when(envelopes.findById(receipt.getId())).thenReturn(Optional.of(receipt));
        w.onDisconnected(new DomainEvents.DeviceDisconnected(user, device));
        verifyNoInteractions(events);
    }
}
