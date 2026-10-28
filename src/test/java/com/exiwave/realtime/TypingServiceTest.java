package com.exiwave.realtime;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.groups.GroupMembershipQuery.GroupPrivacy;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.presence.PresencePrivacyService;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.privacy.Decision;
import com.exiwave.realtime.TypingService.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class TypingServiceTest {
    private final GroupMembershipQuery groups = mock(GroupMembershipQuery.class);
    private final CommunicationAuthorizationService authz = mock(CommunicationAuthorizationService.class);
    private final RelationshipQuery rel = mock(RelationshipQuery.class);
    private final PresencePrivacyService pp = mock(PresencePrivacyService.class);
    private final DeviceRepository devices = mock(DeviceRepository.class);
    private final RateLimiter limiter = mock(RateLimiter.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private TypingService svc;
    private final UUID me = UUID.randomUUID(), a = UUID.randomUUID(), b = UUID.randomUUID(), gid = UUID.randomUUID();
    private final AuthenticatedUser principal = new AuthenticatedUser(me, UUID.randomUUID(), UUID.randomUUID());

    private static Device dev(UUID user) { Device d = mock(Device.class); when(d.getUserId()).thenReturn(user); when(d.getId()).thenReturn(UUID.randomUUID()); return d; }

    @BeforeEach
    void setUp() {
        svc = new TypingService(groups, authz, rel, pp, devices, limiter, events);
        when(pp.typingEnabled(any())).thenReturn(true);
        when(groups.canPost(gid, me)).thenReturn(true);
        when(groups.memberIds(gid)).thenReturn(List.of(me, a, b));
        when(groups.privacy(gid)).thenReturn(GroupPrivacy.DEFAULTS);
        when(rel.blockedEitherDirectionAmong(eq(me), any())).thenReturn(Set.of());
        Device da = dev(a), db = dev(b);
        when(devices.findActiveByUserIds(any())).thenAnswer(i -> {
            List<UUID> ids = i.getArgument(0);
            return java.util.stream.Stream.of(da, db).filter(d -> ids.contains(d.getUserId())).toList();
        });
    }

    private TypingRequest group(Kind k) { return new TypingRequest(Conversation.GROUP, null, gid, k); }

    @Test
    void groupTyping_relaysToOtherMembers_withTtl_neverToSender() {
        assertThat(svc.relay(principal, group(Kind.TYPING))).isEqualTo(2);
        ArgumentCaptor<DomainEvents.RealtimeFrame> c = ArgumentCaptor.forClass(DomainEvents.RealtimeFrame.class);
        verify(events, times(2)).publishEvent(c.capture());
        assertThat(c.getAllValues()).extracting(DomainEvents.RealtimeFrame::userId).containsExactlyInAnyOrder(a, b);
        @SuppressWarnings("unchecked") Map<String, Object> p = (Map<String, Object>) c.getValue().payload();
        assertThat(p).containsEntry("kind", "TYPING").containsEntry("userId", me.toString()).containsEntry("ttlMs", TypingService.TTL_MS);
    }

    @Test
    void groupTypingDisabled_broadcastsNothing() {
        when(groups.privacy(gid)).thenReturn(new GroupPrivacy(false, false, false, true, false, true));
        assertThat(svc.relay(principal, group(Kind.TYPING))).isZero();
        assertThat(svc.relay(principal, group(Kind.RECORDING))).as("recording is separate").isEqualTo(2);
        verify(events, times(2)).publishEvent(any(Object.class));
    }

    @Test
    void recordingDisabled_suppressesRecording() {
        when(groups.privacy(gid)).thenReturn(new GroupPrivacy(false, false, false, true, true, false));
        assertThat(svc.relay(principal, group(Kind.RECORDING))).isZero();
    }

    @Test
    void senderPersonalOff_orNotAllowedToPost_orUnknownGroup_suppresses() {
        when(pp.typingEnabled(me)).thenReturn(false);
        assertThat(svc.relay(principal, group(Kind.TYPING))).isZero();
        when(pp.typingEnabled(me)).thenReturn(true);
        when(groups.canPost(gid, me)).thenReturn(false);
        assertThat(svc.relay(principal, group(Kind.TYPING))).isZero();
        verifyNoInteractions(events);
    }

    @Test
    void recipientsWhoTurnedTypingOff_andBlockedMembers_areSkipped() {
        when(pp.typingEnabled(a)).thenReturn(false);
        assertThat(svc.relay(principal, group(Kind.TYPING))).isEqualTo(1);
        when(pp.typingEnabled(a)).thenReturn(true);
        when(rel.blockedEitherDirectionAmong(eq(me), any())).thenReturn(Set.of(b));
        reset(events);
        assertThat(svc.relay(principal, group(Kind.TYPING))).isEqualTo(1);
    }

    @Test
    void direct_requiresAuthorization_andNoBlock() {
        TypingRequest req = new TypingRequest(Conversation.DIRECT, a, null, Kind.TYPING);
        when(authz.authorize(eq(me), eq(a), any())).thenReturn(Decision.deny(Decision.Reason.PERSON_DENIED, 1L));
        assertThat(svc.relay(principal, req)).isZero();
        when(authz.authorize(eq(me), eq(a), any())).thenReturn(Decision.allow(true, Decision.Reason.ALLOWED, 1L));
        assertThat(svc.relay(principal, req)).isEqualTo(1);
        when(rel.isBlockedEitherDirection(me, a)).thenReturn(true);
        assertThat(svc.relay(principal, req)).isZero();
        assertThat(svc.relay(principal, new TypingRequest(Conversation.DIRECT, me, null, Kind.TYPING))).as("self").isZero();
    }

    @Test
    void rateLimited_silentlyDropped() {
        doThrow(new RuntimeException("slow down")).when(limiter).check(anyString(), anyInt(), any());
        assertThat(svc.relay(principal, group(Kind.TYPING))).isZero();
        verifyNoInteractions(events);
    }
}
