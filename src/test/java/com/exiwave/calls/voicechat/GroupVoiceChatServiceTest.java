package com.exiwave.calls.voicechat;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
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
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Voice chat rules against an in-memory store: start/join/leave, audio-only token, notify-not-ring,
 * the 32-person cap, membership, auto-end after 60 minutes empty, and group events.
 */
class GroupVoiceChatServiceTest {
    private final GroupVoiceChatRepositories.Chats chats = mock(GroupVoiceChatRepositories.Chats.class);
    private final GroupVoiceChatRepositories.Participants participants = mock(GroupVoiceChatRepositories.Participants.class);
    private final GroupMembershipQuery groups = mock(GroupMembershipQuery.class);
    private final DeviceRepository devices = mock(DeviceRepository.class);
    private final CallService callService = mock(CallService.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final RateLimiter rateLimiter = mock(RateLimiter.class);
    private final AuditService audit = mock(AuditService.class);
    private final MutableClock clock = new MutableClock(Instant.parse("2026-11-02T10:00:00Z"));
    private final io.micrometer.core.instrument.simple.SimpleMeterRegistry metrics = new io.micrometer.core.instrument.simple.SimpleMeterRegistry();
    private GroupVoiceChatService service;

    private final UUID groupId = UUID.randomUUID();
    private final AuthenticatedUser me = user();
    private final AuthenticatedUser friend = user();
    private final AuthenticatedUser stranger = user();
    private final Set<UUID> members = new LinkedHashSet<>();
    /** 30 Dec (row 16): members of an admins-only group who are not admins. */
    private final Set<UUID> adminsOnly = new LinkedHashSet<>();

    /** In-memory "database". */
    private final List<GroupVoiceChat> store = new ArrayList<>();
    private final List<GroupVoiceChatParticipant> people = new ArrayList<>();

    static final class MutableClock extends Clock {
        Instant now;
        MutableClock(Instant now) { this.now = now; }
        @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }

    private static AuthenticatedUser user() { return new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID()); }

    private Optional<GroupVoiceChat> active(UUID g) { return store.stream().filter(c -> c.getGroupId().equals(g) && c.isActive()).findFirst(); }
    private List<GroupVoiceChatParticipant> in(UUID chatId) {
        return people.stream().filter(p -> p.getChatId().equals(chatId)).sorted(Comparator.comparing(GroupVoiceChatParticipant::getJoinedAt)).toList();
    }

    @BeforeEach
    void setUp() {
        service = new GroupVoiceChatService(chats, participants, groups, devices, callService, events, rateLimiter, audit, clock, metrics);
        members.addAll(List.of(me.userId(), friend.userId()));
        when(groups.isMember(any(), any())).thenAnswer(i -> i.getArgument(0).equals(groupId) && members.contains(i.<UUID>getArgument(1)));
        when(groups.memberIds(groupId)).thenAnswer(i -> List.copyOf(members));
        org.mockito.Mockito.lenient().when(groups.canPost(any(), any())).thenAnswer(i -> !adminsOnly.contains(i.<UUID>getArgument(1)) && members.contains(i.<UUID>getArgument(1)));
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(any())).thenAnswer(i -> {
            Device d = mock(Device.class);
            when(d.getId()).thenReturn(UUID.randomUUID());
            return List.of(d);
        });
        when(callService.livekitEnabled()).thenReturn(true);
        when(callService.mintLiveKit(anyString(), anyString(), anyList()))
                .thenAnswer(i -> new LiveKitAccess("wss://lk.test", i.getArgument(0), "tok-" + i.getArgument(1), i.getArgument(1), clock.instant()));

        when(chats.insertIfNoneRunning(any(), any(), any(), any())).thenAnswer(i -> {
            if (active(i.getArgument(1)).isPresent()) return 0;
            store.add(new GroupVoiceChat(i.getArgument(0), i.getArgument(1), i.getArgument(2), i.getArgument(3)));
            return 1;
        });
        when(chats.lockActive(any())).thenAnswer(i -> active(i.getArgument(0)));
        when(chats.findActive(any())).thenAnswer(i -> active(i.getArgument(0)));
        when(chats.findAllActive()).thenAnswer(i -> store.stream().filter(GroupVoiceChat::isActive).toList());
        when(chats.save(any(GroupVoiceChat.class))).thenAnswer(i -> i.getArgument(0));
        when(participants.findByChatIdAndUserId(any(), any())).thenAnswer(i -> people.stream()
                .filter(p -> p.getChatId().equals(i.getArgument(0)) && p.getUserId().equals(i.getArgument(1))).findFirst());
        when(participants.countByChatId(any())).thenAnswer(i -> (long) in(i.getArgument(0)).size());
        when(participants.findByChatIdOrderByJoinedAtAsc(any())).thenAnswer(i -> in(i.getArgument(0)));
        when(participants.save(any(GroupVoiceChatParticipant.class))).thenAnswer(i -> { people.add(i.getArgument(0)); return i.getArgument(0); });
        doAnswer(i -> { people.remove(i.<GroupVoiceChatParticipant>getArgument(0)); return null; }).when(participants).delete(any(GroupVoiceChatParticipant.class));
        when(participants.deleteByChatId(any())).thenAnswer(i -> { int n = in(i.getArgument(0)).size(); people.removeIf(p -> p.getChatId().equals(i.getArgument(0))); return n; });
    }

    private List<Object> published() {
        ArgumentCaptor<Object> ev = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeast(0)).publishEvent(ev.capture());
        return ev.getAllValues();
    }

    private List<DomainEvents.RealtimeFrame> frames(String type) {
        return published().stream().filter(e -> e instanceof DomainEvents.RealtimeFrame f && f.type().equals(type)).map(e -> (DomainEvents.RealtimeFrame) e).toList();
    }

    private List<DomainEvents.PushRequested> pushes() {
        return published().stream().filter(e -> e instanceof DomainEvents.PushRequested).map(e -> (DomainEvents.PushRequested) e).toList();
    }

    @Test
    void firstJoinStartsIt_withAudioOnlyToken_andNotifiesOtherMembersWithoutRinging() {
        clock.now = Instant.parse("2026-11-02T10:00:00Z");
        var r = service.join(me, groupId);
        assertThat(r.room()).isEqualTo("vchat-" + groupId);
        assertThat(r.token()).isEqualTo("tok-" + me.userId());
        assertThat(r.url()).isEqualTo("wss://lk.test");
        assertThat(r.startedAt()).isEqualTo(clock.now);
        assertThat(r.participants()).containsExactly(me.userId());
        verify(callService).mintLiveKit("vchat-" + groupId, me.userId().toString(), List.of("microphone"));
        verify(rateLimiter).check(eq("vchat:join:" + me.userId()), anyInt(), any(Duration.class));
        verify(audit).success(me.userId(), me.deviceId(), "GROUP_VOICE_CHAT_STARTED", "group", groupId.toString());

        List<DomainEvents.PushRequested> pushes = pushes();
        assertThat(pushes).hasSize(1);
        DomainEvents.PushRequested p = pushes.get(0);
        assertThat(p.userId()).isEqualTo(friend.userId());
        assertThat(p.type()).isEqualTo("group.voicechat.started");
        assertThat(p.highPriority()).isFalse();           // not a ringing call
        assertThat(p.bypassQuietHours()).isFalse();
        assertThat(p.onlyDeviceId()).isNull();
        assertThat(p.dedupeKey()).startsWith("vchat:").endsWith(":" + friend.userId());
        assertThat(p.data()).containsEntry("groupId", groupId.toString()).containsEntry("startedBy", me.userId().toString());
        // realtime "started" frames to every member's devices (the starter's other devices too); no call.* frames
        assertThat(frames("group.voicechat.started")).extracting(DomainEvents.RealtimeFrame::userId).containsExactlyInAnyOrder(me.userId(), friend.userId());
        assertThat(published()).noneMatch(e -> e instanceof DomainEvents.RealtimeFrame f && f.type().startsWith("call."));
        assertThat(frames("group.voicechat.updated")).isEmpty();
    }

    @Test
    void secondPersonDropsIn_noNewStartNotification_othersSeeUpdate() {
        service.join(me, groupId);
        clearInvocations(events, audit);
        clock.now = clock.now.plusSeconds(30);
        var r = service.join(friend, groupId);
        assertThat(r.participants()).containsExactly(me.userId(), friend.userId());
        assertThat(r.startedAt()).isEqualTo(Instant.parse("2026-11-02T10:00:00Z"));
        assertThat(pushes()).isEmpty();
        assertThat(frames("group.voicechat.started")).isEmpty();
        List<DomainEvents.RealtimeFrame> up = frames("group.voicechat.updated");
        assertThat(up).hasSize(2);
        @SuppressWarnings("unchecked") Map<String, Object> data = (Map<String, Object>) up.get(0).payload();
        assertThat(data).containsEntry("groupId", groupId.toString()).containsEntry("active", true)
                .containsEntry("participants", List.of(me.userId().toString(), friend.userId().toString()));
        verifyNoInteractions(audit);
    }

    @Test
    void joiningAgainIsIdempotent_newTokenNoBroadcast() {
        service.join(me, groupId);
        clearInvocations(events);
        var again = service.join(me, groupId);
        assertThat(again.participants()).containsExactly(me.userId());
        assertThat(people).hasSize(1);
        assertThat(published()).isEmpty();
    }

    @Test
    void adminsOnlyGroup_memberCannotStart_butCanJoinARunningOne() {
        adminsOnly.add(friend.userId());
        assertThatThrownBy(() -> service.join(friend, groupId)).isInstanceOf(ApiException.class).hasMessageContaining("Only admins");
        verify(chats, never()).insertIfNoneRunning(any(), any(), any(), any());
        service.join(me, groupId);
        assertThat(service.join(friend, groupId).participants()).contains(friend.userId());
    }

    @Test
    void nonMemberIsForbidden_everywhere_andNothingIsMinted() {
        for (Runnable r : List.<Runnable>of(() -> service.join(stranger, groupId), () -> service.current(stranger, groupId), () -> service.leave(stranger, groupId))) {
            assertThatThrownBy(r::run).isInstanceOf(ApiException.class).hasMessage("You are not in this group.")
                    .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.PERMISSION_DENIED);
        }
        verify(callService, never()).mintLiveKit(anyString(), anyString(), anyList());
        verify(chats, never()).insertIfNoneRunning(any(), any(), any(), any());
        verifyNoInteractions(rateLimiter);
    }

    @Test
    void withoutLiveKit_is409_beforeAnythingIsCreated() {
        when(callService.livekitEnabled()).thenReturn(false);
        assertThatThrownBy(() -> service.join(me, groupId)).hasMessage("Voice chats aren't available right now.")
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.INVALID_STATE);
        assertThat(store).isEmpty();
    }

    @Test
    void lostStartRace_withoutARunningChat_is409() {
        doReturn(0).when(chats).insertIfNoneRunning(any(), any(), any(), any());
        assertThatThrownBy(() -> service.join(me, groupId)).hasMessage("Voice chats aren't available right now.");
    }

    @Test
    void capIs32_the33rdIsRefused_butSomeoneAlreadyInMayRejoin() {
        service.join(me, groupId);
        UUID chatId = store.get(0).getId();
        for (int i = 0; i < 31; i++) people.add(new GroupVoiceChatParticipant(chatId, UUID.randomUUID(), clock.now.plusSeconds(i + 1)));
        assertThat(in(chatId)).hasSize(32);
        assertThatThrownBy(() -> service.join(friend, groupId)).hasMessage("This voice chat is full.")
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.INVALID_STATE);
        assertThat(service.join(me, groupId).participants()).hasSize(32);
        // one leaves → room for one more
        people.remove(in(chatId).get(31));
        assertThat(service.join(friend, groupId).participants()).hasSize(32).contains(friend.userId());
        assertThat(GroupVoiceChatService.MAX_PARTICIPANTS).isEqualTo(32);
    }

    @Test
    void currentShowsWhoIsIn_orInactive() {
        assertThat(service.current(me, groupId)).isEqualTo(new GroupVoiceChatService.VoiceChatView(false, null, List.of()));
        service.join(me, groupId);
        var v = service.current(friend, groupId);
        assertThat(v.active()).isTrue();
        assertThat(v.startedAt()).isEqualTo(clock.now);
        assertThat(v.participants()).containsExactly(me.userId());
    }

    @Test
    void leaving_updatesOthers_andTheLastOneOutEndsIt() {
        service.join(me, groupId);
        service.join(friend, groupId);
        clearInvocations(events);
        var v = service.leave(me, groupId);
        assertThat(v.active()).isTrue();
        assertThat(v.participants()).containsExactly(friend.userId());
        assertThat(frames("group.voicechat.updated")).hasSize(2);
        assertThat(frames("group.voicechat.ended")).isEmpty();

        clearInvocations(events);
        clock.now = clock.now.plusSeconds(60);
        var last = service.leave(friend, groupId);
        assertThat(last.active()).isFalse();
        assertThat(last.participants()).isEmpty();
        GroupVoiceChat chat = store.get(0);
        assertThat(chat.isActive()).isFalse();
        assertThat(chat.getEndedAt()).isEqualTo(clock.now);
        assertThat(chat.getEndReason()).isEqualTo("last_left");
        List<DomainEvents.RealtimeFrame> ended = frames("group.voicechat.ended");
        assertThat(ended).extracting(DomainEvents.RealtimeFrame::userId).containsExactlyInAnyOrder(me.userId(), friend.userId());
        @SuppressWarnings("unchecked") Map<String, Object> data = (Map<String, Object>) ended.get(0).payload();
        assertThat(data).containsEntry("active", false).containsEntry("participants", List.of());
        assertThat(service.current(me, groupId).active()).isFalse();

        // a new one can start afterwards (and notifies again)
        clearInvocations(events);
        assertThat(service.join(friend, groupId).participants()).containsExactly(friend.userId());
        assertThat(pushes()).extracting(DomainEvents.PushRequested::userId).containsExactly(me.userId());
    }

    @Test
    void leavingWhenNotInIt_orWhenNothingRuns_isANoOp() {
        assertThat(service.leave(me, groupId).active()).isFalse();
        service.join(me, groupId);
        clearInvocations(events);
        var v = service.leave(friend, groupId);
        assertThat(v.active()).isTrue();
        assertThat(v.participants()).containsExactly(me.userId());
        assertThat(published()).isEmpty();
        verify(participants, never()).delete(any(GroupVoiceChatParticipant.class));
    }

    @Test
    void sweep_dropsFormerMembers_thenEndsAfter60MinutesEmpty() {
        service.join(me, groupId);
        service.join(friend, groupId);
        GroupVoiceChat chat = store.get(0);
        members.remove(friend.userId());   // removed from the group (event missed)
        clock.now = clock.now.plusSeconds(10);
        service.sweep();
        assertThat(in(chat.getId())).extracting(GroupVoiceChatParticipant::getUserId).containsExactly(me.userId());
        assertThat(chat.getEmptySince()).isNull();
        assertThat(chat.isActive()).isTrue();

        members.remove(me.userId());
        Instant emptied = clock.now.plusSeconds(5);
        clock.now = emptied;
        service.sweep();
        assertThat(in(chat.getId())).isEmpty();
        assertThat(chat.getEmptySince()).isEqualTo(emptied);
        assertThat(chat.isActive()).isTrue();

        clock.now = emptied.plus(Duration.ofMinutes(60)).minusSeconds(1);
        service.sweep();
        assertThat(chat.isActive()).isTrue();

        clock.now = emptied.plus(Duration.ofMinutes(60));
        service.sweep();
        assertThat(chat.isActive()).isFalse();
        assertThat(chat.getEndReason()).isEqualTo("empty");
    }

    @Test
    void sweep_leavesBusyChatsAlone() {
        service.join(me, groupId);
        clock.now = clock.now.plus(Duration.ofHours(5));
        clearInvocations(events);
        service.sweep();
        assertThat(store.get(0).isActive()).isTrue();
        assertThat(published()).isEmpty();
    }

    @Test
    void rejoiningAnEmptiedChatStopsTheIdleClock() {
        service.join(me, groupId);
        GroupVoiceChat chat = store.get(0);
        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.member-left", me.userId(), me.userId(), List.of()));
        assertThat(chat.getEmptySince()).isNotNull();
        service.join(friend, groupId);
        assertThat(chat.getEmptySince()).isNull();
        clock.now = clock.now.plus(Duration.ofHours(2));
        service.sweep();
        assertThat(chat.isActive()).isTrue();
    }

    @Test
    void groupEvents_removeTheSubject_orEndOnDelete() {
        service.join(me, groupId);
        service.join(friend, groupId);
        GroupVoiceChat chat = store.get(0);
        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.member-removed", me.userId(), friend.userId(), List.of()));
        assertThat(in(chat.getId())).extracting(GroupVoiceChatParticipant::getUserId).containsExactly(me.userId());
        // unrelated events and events without a subject change nothing
        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.updated", me.userId(), me.userId(), List.of()));
        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.member-left", me.userId(), null, List.of()));
        assertThat(in(chat.getId())).hasSize(1);
        assertThat(chat.isActive()).isTrue();

        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.deleted", me.userId(), null, List.of()));
        assertThat(chat.isActive()).isFalse();
        assertThat(chat.getEndReason()).isEqualTo("group_deleted");
        assertThat(in(chat.getId())).isEmpty();
        // nothing running: events are ignored
        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.deleted", me.userId(), null, List.of()));
        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.member-left", me.userId(), me.userId(), List.of()));
    }

    @Test
    void metricsCountStartsAndEndsByReason() {
        service.join(me, groupId);
        service.join(friend, groupId);
        assertThat(metrics.counter("exiwave.voicechats.started").count()).isEqualTo(1.0);
        service.leave(me, groupId);
        service.leave(friend, groupId);
        assertThat(metrics.counter("exiwave.voicechats.ended", "reason", "last_left").count()).isEqualTo(1.0);
    }

    @Test
    void memberLeftEvent_dropsOnlyThatPerson_andTellsTheOthers() {
        service.join(me, groupId);
        service.join(friend, groupId);
        GroupVoiceChat chat = store.get(0);
        clearInvocations(events);
        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.member-left", friend.userId(), friend.userId(), List.of()));
        assertThat(in(chat.getId())).extracting(GroupVoiceChatParticipant::getUserId).containsExactly(me.userId());
        assertThat(chat.isActive()).isTrue();
        assertThat(chat.getEmptySince()).isNull();
        List<DomainEvents.RealtimeFrame> up = frames("group.voicechat.updated");
        assertThat(up).isNotEmpty();
        @SuppressWarnings("unchecked") Map<String, Object> data = (Map<String, Object>) up.get(0).payload();
        assertThat(data).containsEntry("participants", List.of(me.userId().toString()));
        assertThat(frames("group.voicechat.ended")).isEmpty();

        // someone who isn't in the voice chat leaving the group changes nothing and tells nobody
        clearInvocations(events);
        service.onGroupEvent(new DomainEvents.GroupEvent(groupId, "group.member-removed", me.userId(), stranger.userId(), List.of()));
        assertThat(published()).isEmpty();
        assertThat(in(chat.getId())).hasSize(1);
        // an event for another group doesn't touch this one
        service.onGroupEvent(new DomainEvents.GroupEvent(UUID.randomUUID(), "group.deleted", me.userId(), null, List.of()));
        assertThat(chat.isActive()).isTrue();
    }

    @Test
    void participantKeyEquality() {
        UUID c = UUID.randomUUID(), u = UUID.randomUUID();
        var k = new GroupVoiceChatParticipant.Key(c, u);
        assertThat(k).isEqualTo(new GroupVoiceChatParticipant.Key(c, u)).hasSameHashCodeAs(new GroupVoiceChatParticipant.Key(c, u));
        assertThat(k).isNotEqualTo(new GroupVoiceChatParticipant.Key(c, UUID.randomUUID()));
        assertThat(k).isNotEqualTo(new GroupVoiceChatParticipant.Key(UUID.randomUUID(), u));
        assertThat(k).isNotEqualTo("not a key");
        assertThat(k.hashCode()).isEqualTo(Objects.hash(c, u));
        assertThat(new GroupVoiceChatParticipant.Key()).isEqualTo(new GroupVoiceChatParticipant.Key());
        var p = new GroupVoiceChatParticipant(c, u, clock.now);
        assertThat(p.getChatId()).isEqualTo(c);
        assertThat(p.getUserId()).isEqualTo(u);
        assertThat(p.getJoinedAt()).isEqualTo(clock.now);
    }

    @Test
    void accountErasureRemovesParticipation() {
        assertThat(service.domain()).isEqualTo("voicechats");
        service.eraseUserData(me.userId());
        verify(participants).deleteByUserId(me.userId());
    }

    @Test
    void entityRules() {
        Instant t = Instant.parse("2026-11-02T10:00:00Z");
        GroupVoiceChat c = new GroupVoiceChat(UUID.randomUUID(), groupId, me.userId(), t);
        assertThat(c.idleFor(Duration.ofMinutes(60), t.plus(Duration.ofDays(1)))).isFalse();   // never emptied
        c.emptied(t);
        c.emptied(t.plusSeconds(100));                                                        // clock does not restart
        assertThat(c.getEmptySince()).isEqualTo(t);
        assertThat(c.idleFor(Duration.ofMinutes(60), t.plus(Duration.ofMinutes(60)))).isTrue();
        c.occupied();
        assertThat(c.getEmptySince()).isNull();
        c.end(t, "a");
        c.end(t.plusSeconds(5), "b");                                                         // first end wins
        assertThat(c.getEndedAt()).isEqualTo(t);
        assertThat(c.getEndReason()).isEqualTo("a");
        c.emptied(t);
        assertThat(c.idleFor(Duration.ZERO, t.plusSeconds(1))).isFalse();                   // ended: never idle
        assertThat(c.getStartedBy()).isEqualTo(me.userId());
        assertThat(GroupVoiceChatService.room(groupId)).isEqualTo("vchat-" + groupId);
    }
}
