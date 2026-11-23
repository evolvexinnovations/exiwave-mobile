package com.exiwave.messaging;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.DeviceService;
import com.exiwave.messaging.dto.MessagingDtos.*;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.privacy.PolicyService;
import com.exiwave.privacy.PolicySnapshot;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** With group read tracking off, a READ ack is stored as PERSISTED (never collected), and the sender gets no READ. */
class GroupReadCollectionTest {
    @Test
    void readAck_inUntrackedGroup_isNotCollected_andNotReported() {
        var envelopes = mock(MessagingRepositories.Envelopes.class);
        var deliveries = mock(MessagingRepositories.Deliveries.class);
        var groups = mock(GroupMembershipQuery.class);
        var policies = mock(PolicyService.class);
        var props = mock(ExiWaveProperties.class, RETURNS_DEEP_STUBS);
        when(props.messaging().queueRetention()).thenReturn(Duration.ofDays(7));
        when(props.messaging().maxPendingPerRecipientDevice()).thenReturn(1000);
        Clock clock = Clock.fixed(Instant.parse("2026-10-28T10:00:00Z"), ZoneOffset.UTC);
        MessagingService svc = new MessagingService(envelopes, deliveries, mock(DeviceRepository.class), mock(DeviceService.class),
                mock(CommunicationAuthorizationService.class), policies, mock(RelationshipQuery.class), groups, mock(RateLimiter.class),
                mock(ApplicationEventPublisher.class), new ObjectMapper(), props, clock, new SimpleMeterRegistry());

        UUID groupId = UUID.randomUUID(), reader = UUID.randomUUID(), readerDevice = UUID.randomUUID();
        MessageEnvelope env = new MessageEnvelope(UUID.randomUUID(), UUID.randomUUID(), "c1", "GROUP", null, groupId, "text", null, new byte[]{1}, 1,
                clock.instant(), clock.instant().plusSeconds(60));
        MessageDelivery d = new MessageDelivery(env.getId(), reader, readerDevice, new byte[]{1}, clock.instant(), clock.instant().plusSeconds(60));
        d.advance(DeliveryState.PERSISTED, clock.instant());
        when(envelopes.findById(env.getId())).thenReturn(Optional.of(env));
        when(envelopes.save(any(MessageEnvelope.class))).thenAnswer(i -> i.getArgument(0));
        when(envelopes.findFullyAcknowledged(any())).thenReturn(List.of());
        when(deliveries.findByEnvelopeIdAndRecipientDeviceId(env.getId(), readerDevice)).thenReturn(Optional.of(d));
        // A group whose admins turned read receipts off (new groups have them on since 23 Nov 2026).
        when(groups.privacy(groupId)).thenReturn(new GroupMembershipQuery.GroupPrivacy(false, false, false, true, true, true));
        PolicySnapshot snap = mock(PolicySnapshot.class);
        when(snap.readReceiptsEnabled()).thenReturn(true);
        when(policies.snapshot(reader)).thenReturn(snap);

        svc.ack(new AuthenticatedUser(reader, readerDevice, UUID.randomUUID()), new AckRequest(List.of(new Ack(env.getId(), DeliveryState.READ))));

        assertThat(d.getState()).isEqualTo(DeliveryState.PERSISTED);
        verify(envelopes, never()).save(argThatIsReceipt());
    }

    private static MessageEnvelope argThatIsReceipt() {
        return org.mockito.ArgumentMatchers.argThat(e -> e != null && "receipt".equals(e.getContentType()));
    }
}
