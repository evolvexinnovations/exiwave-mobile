package com.exiwave.calls.group;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMember;
import com.exiwave.groups.GroupRepositories;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class GroupCallServiceTest {
    @Mock GroupCallRepositories.Calls calls;
    @Mock GroupCallRepositories.Participants participants;
    @Mock GroupRepositories.Members members;
    @Mock DeviceRepository devices;
    @Mock CallService callService;
    @Mock ApplicationEventPublisher events;
    @Mock RateLimiter rateLimiter;
    @Mock AuditService audit;
    private final Clock clock = Clock.fixed(Instant.parse("2026-10-23T10:00:00Z"), ZoneOffset.UTC);
    private GroupCallService service;

    private final UUID groupId = UUID.randomUUID();
    private final AuthenticatedUser me = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
    private final UUID other = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        service = new GroupCallService(calls, participants, members, devices, callService, events, rateLimiter, audit, clock, new SimpleMeterRegistry());
        lenient().when(calls.save(any(GroupCall.class))).thenAnswer(i -> i.getArgument(0));
        lenient().when(participants.save(any(GroupCallParticipant.class))).thenAnswer(i -> i.getArgument(0));
        lenient().when(members.findByGroupIdAndUserId(eq(groupId), eq(me.userId()))).thenReturn(Optional.of(mock(GroupMember.class)));
        lenient().when(members.memberIds(groupId)).thenReturn(List.of(me.userId(), other));
        lenient().when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(any())).thenReturn(List.of(mock(Device.class)));
        lenient().when(callService.livekitEnabled()).thenReturn(true);
        lenient().when(callService.mintLiveKit(anyString(), anyString())).thenAnswer(i -> new LiveKitAccess("wss://x", i.getArgument(0), "tok", i.getArgument(1), clock.instant()));
    }

    @Test
    void start_inAdminsOnlyGroup_memberIsRefused_andNobodyIsRung() {
        com.exiwave.groups.GroupMembershipQuery q = mock(com.exiwave.groups.GroupMembershipQuery.class);
        when(q.canPost(groupId, me.userId())).thenReturn(false);
        service.setGroupQuery(q);
        when(calls.findFirstByGroupIdAndStateOrderByCreatedAtDesc(groupId, GroupCall.State.ACTIVE)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.start(me, groupId, "VIDEO")).isInstanceOf(ApiException.class).hasMessageContaining("Only admins");
        verify(calls, never()).save(any());
        verify(events, never()).publishEvent(any());
    }

    @Test
    void start_createsCallJoinsStarterAndRingsOtherMembers() {
        when(calls.findFirstByGroupIdAndStateOrderByCreatedAtDesc(groupId, GroupCall.State.ACTIVE)).thenReturn(Optional.empty());
        when(calls.findById(any())).thenAnswer(i -> Optional.of(new GroupCall(groupId, me.userId(), "AUDIO", clock.instant())));
        when(participants.countByCallIdAndLeftAtIsNull(any())).thenReturn(1L);

        var r = service.start(me, groupId, "AUDIO");
        assertThat(r.livekit().room()).startsWith("gcall-");
        assertThat(r.livekit().identity()).isEqualTo(me.userId().toString());

        ArgumentCaptor<Object> ev = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeastOnce()).publishEvent(ev.capture());
        // the OTHER member gets a push + a ringing frame; the starter does not get rung
        assertThat(ev.getAllValues().stream().filter(e -> e instanceof DomainEvents.PushRequested p && p.userId().equals(other) && p.type().equals("call.group"))).hasSize(1);
        assertThat(ev.getAllValues().stream().filter(e -> e instanceof DomainEvents.PushRequested p && p.userId().equals(me.userId()))).isEmpty();
    }

    @Test
    void nonMemberCannotStartOrJoin() {
        AuthenticatedUser stranger = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        when(members.findByGroupIdAndUserId(groupId, stranger.userId())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.start(stranger, groupId, "AUDIO")).isInstanceOf(ApiException.class);
    }

    @Test
    void lastParticipantLeavingEndsTheCallAndTellsEveryone() {
        GroupCall call = new GroupCall(groupId, me.userId(), "VIDEO", clock.instant());
        when(calls.findById(call.getId())).thenReturn(Optional.of(call));
        GroupCallParticipant p = new GroupCallParticipant(call.getId(), me.userId(), clock.instant());
        when(participants.findByCallIdAndUserId(call.getId(), me.userId())).thenReturn(Optional.of(p));
        when(participants.countByCallIdAndLeftAtIsNull(call.getId())).thenReturn(0L);
        when(participants.findByCallId(call.getId())).thenReturn(List.of(p));

        var v = service.leave(me, call.getId());
        assertThat(v.state()).isEqualTo("ENDED");
        assertThat(call.isActive()).isFalse();
        ArgumentCaptor<Object> ev = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeastOnce()).publishEvent(ev.capture());
        assertThat(ev.getAllValues().stream().anyMatch(e -> e instanceof DomainEvents.RealtimeFrame f && f.type().equals("call.group-ended"))).isTrue();
    }

    @Test
    void onlyStarterOrAdminCanEndForAll() {
        GroupCall call = new GroupCall(groupId, other, "AUDIO", clock.instant());
        when(calls.findById(call.getId())).thenReturn(Optional.of(call));
        GroupMember plain = mock(GroupMember.class);
        when(plain.getRole()).thenReturn(GroupMember.Role.MEMBER);
        when(members.findByGroupIdAndUserId(groupId, me.userId())).thenReturn(Optional.of(plain));
        assertThatThrownBy(() -> service.endForAll(me, call.getId())).isInstanceOf(ApiException.class);
    }
}
