package com.exiwave.messaging;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.DeviceService;
import com.exiwave.messaging.dto.MessagingDtos.SendDirectRequest;
import com.exiwave.privacy.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** "Message yourself": no policy checks, delivered to the sender's other devices only, never pushed. */
class MessageToSelfTest {
    private static final String CT = Base64.getEncoder().encodeToString(new byte[]{1, 2, 3});
    private final MessagingRepositories.Envelopes envelopes = mock(MessagingRepositories.Envelopes.class);
    private final MessagingRepositories.Deliveries deliveries = mock(MessagingRepositories.Deliveries.class);
    private final DeviceRepository devices = mock(DeviceRepository.class);
    private final CommunicationAuthorizationService authz = mock(CommunicationAuthorizationService.class);
    private final RelationshipQuery relationships = mock(RelationshipQuery.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final Clock clock = Clock.fixed(Instant.parse("2026-11-02T10:00:00Z"), ZoneOffset.UTC);
    private final SimpleMeterRegistry metrics = new SimpleMeterRegistry();
    private MessagingService svc;

    private final UUID me = UUID.randomUUID();
    private final Device phone = device(me), web = device(me), tablet = device(me);
    private final AuthenticatedUser fromPhone = new AuthenticatedUser(me, phone.getId(), UUID.randomUUID());
    private final List<MessageDelivery> saved = new ArrayList<>();

    private static Device device(UUID owner) {
        Device d = mock(Device.class);
        UUID id = UUID.randomUUID();
        when(d.getId()).thenReturn(id);
        when(d.getUserId()).thenReturn(owner);
        return d;
    }

    @BeforeEach
    void setUp() {
        var props = mock(ExiWaveProperties.class, RETURNS_DEEP_STUBS);
        when(props.messaging().queueRetention()).thenReturn(Duration.ofDays(7));
        when(props.messaging().maxPendingPerRecipientDevice()).thenReturn(1000);
        when(props.messaging().maxEnvelopeBytes()).thenReturn(65536);
        svc = new MessagingService(envelopes, deliveries, devices, mock(DeviceService.class), authz, mock(PolicyService.class), relationships,
                mock(GroupMembershipQuery.class), mock(RateLimiter.class), events, new ObjectMapper(), props, clock, metrics);
        when(envelopes.findBySenderIdAndClientMessageId(any(), any())).thenReturn(Optional.empty());
        when(envelopes.save(any(MessageEnvelope.class))).thenAnswer(i -> i.getArgument(0));
        when(envelopes.saveAndFlush(any(MessageEnvelope.class))).thenAnswer(i -> i.getArgument(0)); // 23 Dec: sends flush so the database can number them
        when(envelopes.nextSequence()).thenReturn(42L);
        when(deliveries.save(any(MessageDelivery.class))).thenAnswer(i -> { saved.add(i.getArgument(0)); return i.getArgument(0); });
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me)).thenReturn(List.of(phone, web, tablet));
    }

    private SendDirectRequest toSelf(String cid, Map<UUID, String> perDevice) {
        return new SendDirectRequest(me, cid, "text", null, CT, perDevice, null);
    }

    @Test
    void goesToMyOtherDevicesOnly_withoutAnyPolicyCheck_orPush() {
        var r = svc.sendDirect(fromPhone, toSelf("n1", null));
        assertThat(r.duplicate()).isFalse();
        assertThat(r.queuedDevices()).isEqualTo(2);
        assertThat(r.sequence()).isEqualTo(42L);
        assertThat(r.expiresAt()).isEqualTo(clock.instant().plus(Duration.ofDays(7)));
        assertThat(saved).extracting(MessageDelivery::getRecipientDeviceId).containsExactly(web.getId(), tablet.getId());
        assertThat(saved).extracting(MessageDelivery::getRecipientUserId).containsOnly(me);
        verifyNoInteractions(authz, relationships);
        assertThat(metrics.counter("exiwave.messaging.accepted", "type", "self").count()).isEqualTo(1.0);
        assertThat(metrics.counter("exiwave.messaging.accepted", "type", "direct").count()).isZero();

        ArgumentCaptor<MessageEnvelope> env = ArgumentCaptor.forClass(MessageEnvelope.class);
        verify(envelopes).saveAndFlush(env.capture()); // 23 Dec: flushed so the database numbers it
        assertThat(env.getValue().getSenderId()).isEqualTo(me);
        assertThat(env.getValue().getRecipientUserId()).isEqualTo(me);
        assertThat(env.getValue().getSenderDeviceId()).isEqualTo(phone.getId());
        assertThat(env.getValue().getConversationType()).isEqualTo("DIRECT");

        ArgumentCaptor<Object> ev = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeastOnce()).publishEvent(ev.capture());
        assertThat(ev.getAllValues()).noneMatch(e -> e instanceof DomainEvents.PushRequested);
        assertThat(ev.getAllValues()).filteredOn(e -> e instanceof DomainEvents.RealtimeFrame)
                .extracting(e -> ((DomainEvents.RealtimeFrame) e).deviceId()).containsExactly(web.getId(), tablet.getId());
    }

    @Test
    void perDeviceCiphertextsAreHonoured_andTheSendingDeviceNeverGetsItBack() {
        String forWeb = Base64.getEncoder().encodeToString(new byte[]{9});
        svc.sendDirect(fromPhone, toSelf("n2", Map.of(web.getId(), forWeb, phone.getId(), forWeb)));
        assertThat(saved).extracting(MessageDelivery::getRecipientDeviceId).doesNotContain(phone.getId());
        MessageDelivery w = saved.stream().filter(d -> d.getRecipientDeviceId().equals(web.getId())).findFirst().orElseThrow();
        assertThat(w.getCiphertext()).containsExactly(9);
    }

    @Test
    void onlyDevice_isAcceptedWithNothingQueued() {
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me)).thenReturn(List.of(phone));
        var r = svc.sendDirect(fromPhone, toSelf("n3", null));
        assertThat(r.queuedDevices()).isZero();
        assertThat(r.envelopeId()).isNotNull();
        assertThat(saved).isEmpty();
    }

    @Test
    void retryIsIdempotent() {
        MessageEnvelope prior = new MessageEnvelope(me, phone.getId(), "n4", "DIRECT", me, null, "text", null, new byte[]{1}, 7, clock.instant(), clock.instant().plusSeconds(60));
        when(envelopes.findBySenderIdAndClientMessageId(me, "n4")).thenReturn(Optional.of(prior));
        var r = svc.sendDirect(fromPhone, toSelf("n4", null));
        assertThat(r.duplicate()).isTrue();
        assertThat(r.envelopeId()).isEqualTo(prior.getId());
        verify(envelopes, never()).save(any());
    }

    @Test
    void reservedTypesAndBadCiphertextStillRejected() {
        assertThatThrownBy(() -> svc.sendDirect(fromPhone, new SendDirectRequest(me, "n5", "receipt", null, CT, null, null)))
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.BAD_REQUEST);
        assertThatThrownBy(() -> svc.sendDirect(fromPhone, new SendDirectRequest(me, "n6", "text", null, "%%%", null, null)))
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.BAD_REQUEST);
        verify(envelopes, never()).save(any());
    }

    @Test
    void someoneElse_stillGoesThroughThePolicy() {
        UUID other = UUID.randomUUID();
        when(authz.authorize(me, other, Channel.MESSAGE)).thenReturn(Decision.deny(Decision.Reason.values()[0], 1));
        assertThatThrownBy(() -> svc.sendDirect(fromPhone, new SendDirectRequest(other, "n7", "text", null, CT, null, null)))
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.COMMUNICATION_NOT_ALLOWED);
    }
}
