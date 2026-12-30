package com.exiwave.calls.voicechat;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Drop-in group voice chats (WhatsApp "voice chat"): any member starts one, members drop in and out, nobody is
 * rung. Starting it tells members with a {@code group.voicechat.started} realtime frame and a normal (not
 * high-priority, not call-channel) push. Audio only: the LiveKit token may publish the microphone and nothing
 * else. Room = {@code vchat-<groupId>}. Ends when the last person leaves, or after {@link #EMPTY_TTL} with nobody
 * in it (e.g. people removed from the group while in it). State lives in the database like group calls.
 */
@Service
public class GroupVoiceChatService implements AccountDataEraser {
    public static final int MAX_PARTICIPANTS = 32;
    static final Duration EMPTY_TTL = Duration.ofMinutes(60);
    static final String UNAVAILABLE = "Voice chats aren't available right now.";
    static final String FULL = "This voice chat is full.";
    static final String NOT_MEMBER = "You are not in this group.";
    static final String ADMINS_ONLY = "Only admins can start calls in this group.";
    static final String STARTED = "group.voicechat.started";
    static final String UPDATED = "group.voicechat.updated";
    static final String ENDED = "group.voicechat.ended";

    /** POST result: what the app needs to connect. */
    public record JoinResult(String room, String token, String url, Instant startedAt, List<UUID> participants) {}
    /** GET result. {@code startedAt} is absent when no voice chat is running. */
    public record VoiceChatView(boolean active, Instant startedAt, List<UUID> participants) {
        static final VoiceChatView NONE = new VoiceChatView(false, null, List.of());
    }

    private final GroupVoiceChatRepositories.Chats chats;
    private final GroupVoiceChatRepositories.Participants participants;
    private final GroupMembershipQuery groups;
    private final DeviceRepository devices;
    private final CallService callService;
    private final ApplicationEventPublisher events;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final Clock clock;
    private final MeterRegistry metrics;

    public GroupVoiceChatService(GroupVoiceChatRepositories.Chats chats, GroupVoiceChatRepositories.Participants participants,
                                 GroupMembershipQuery groups, DeviceRepository devices, CallService callService,
                                 ApplicationEventPublisher events, RateLimiter rateLimiter, AuditService audit, Clock clock, MeterRegistry metrics) {
        this.chats = chats; this.participants = participants; this.groups = groups; this.devices = devices; this.callService = callService;
        this.events = events; this.rateLimiter = rateLimiter; this.audit = audit; this.clock = clock; this.metrics = metrics;
    }

    static String room(UUID groupId) { return "vchat-" + groupId; }

    private void requireMember(UUID groupId, UUID userId) {
        if (!groups.isMember(groupId, userId)) throw ApiException.forbidden(NOT_MEMBER);
    }

    /** Start the group's voice chat if none is running, and join it. Idempotent for someone already in it. */
    @Transactional
    public JoinResult join(AuthenticatedUser me, UUID groupId) {
        requireMember(groupId, me.userId());
        if (!callService.livekitEnabled()) throw ApiException.invalidState(UNAVAILABLE);
        rateLimiter.check("vchat:join:" + me.userId(), 30, Duration.ofMinutes(10));
        // 30 Dec (tester row 16): in a group where only admins can send messages, only admins can START a voice chat.
        // Anyone in the group can still join one that is running.
        if (chats.findActive(groupId).isEmpty() && !groups.canPost(groupId, me.userId())) throw ApiException.forbidden(ADMINS_ONLY);
        Instant now = clock.instant();
        UUID newId = UUID.randomUUID();
        boolean started = chats.insertIfNoneRunning(newId, groupId, me.userId(), now) == 1;
        GroupVoiceChat chat = chats.lockActive(groupId).orElseThrow(() -> ApiException.invalidState(UNAVAILABLE));

        boolean added = false;
        if (participants.findByChatIdAndUserId(chat.getId(), me.userId()).isEmpty()) {
            if (participants.countByChatId(chat.getId()) >= MAX_PARTICIPANTS) throw ApiException.invalidState(FULL);
            participants.save(new GroupVoiceChatParticipant(chat.getId(), me.userId(), now));
            added = true;
        }
        chat.occupied();
        chats.save(chat);
        List<UUID> present = present(chat);

        if (started) {
            metrics.counter("exiwave.voicechats.started").increment();
            audit.success(me.userId(), me.deviceId(), "GROUP_VOICE_CHAT_STARTED", "group", groupId.toString());
            Map<String, String> data = Map.of("groupId", groupId.toString(), "startedBy", me.userId().toString());
            for (UUID uid : groups.memberIds(groupId)) {
                frame(uid, STARTED, data);
                // Not a ringing call: a normal group notification (the group channel), never to the starter.
                if (!uid.equals(me.userId())) {
                    events.publishEvent(new DomainEvents.PushRequested(uid, null, STARTED, "vchat:" + chat.getId() + ":" + uid, data, false, false));
                }
            }
        } else if (added) {
            broadcast(chat, UPDATED, present);
        }
        LiveKitAccess lk = callService.mintLiveKit(room(groupId), me.userId().toString(), CallService.AUDIO_ONLY);
        return new JoinResult(lk.room(), lk.token(), lk.url(), chat.getStartedAt(), present);
    }

    @Transactional(readOnly = true)
    public VoiceChatView current(AuthenticatedUser me, UUID groupId) {
        requireMember(groupId, me.userId());
        return chats.findActive(groupId).map(c -> new VoiceChatView(true, c.getStartedAt(), present(c))).orElse(VoiceChatView.NONE);
    }

    /** Leave. When the last person leaves, the voice chat ends for everyone. Leaving when not in it is a no-op. */
    @Transactional
    public VoiceChatView leave(AuthenticatedUser me, UUID groupId) {
        requireMember(groupId, me.userId());
        Optional<GroupVoiceChat> found = chats.lockActive(groupId);
        if (found.isEmpty()) return VoiceChatView.NONE;
        GroupVoiceChat chat = found.get();
        Optional<GroupVoiceChatParticipant> mine = participants.findByChatIdAndUserId(chat.getId(), me.userId());
        if (mine.isEmpty()) return new VoiceChatView(true, chat.getStartedAt(), present(chat));
        participants.delete(mine.get());
        participants.flush();
        if (participants.countByChatId(chat.getId()) == 0) {
            end(chat, clock.instant(), "last_left");
            return VoiceChatView.NONE;
        }
        List<UUID> present = present(chat);
        broadcast(chat, UPDATED, present);
        return new VoiceChatView(true, chat.getStartedAt(), present);
    }

    /** Someone left / was removed from the group, or the group was deleted: they are out of its voice chat too. */
    // Joins the group change's transaction (not AFTER_COMMIT + REQUIRES_NEW): a nested transaction needed a second DB
    // connection per request and starved the pool under load. See GroupEventRelay.
    @org.springframework.context.event.EventListener
    @Transactional
    public void onGroupEvent(DomainEvents.GroupEvent e) {
        if ("group.deleted".equals(e.type())) {
            chats.lockActive(e.groupId()).ifPresent(c -> end(c, clock.instant(), "group_deleted"));
        } else if (("group.member-left".equals(e.type()) || "group.member-removed".equals(e.type())) && e.subjectId() != null) {
            chats.lockActive(e.groupId()).ifPresent(c -> drop(c, e.subjectId()));
        }
    }

    /**
     * Housekeeping: drop people who are no longer in the group (missed events), and end voice chats that have
     * had nobody in them for {@link #EMPTY_TTL}.
     */
    @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT45S")
    @Transactional
    public void sweep() {
        Instant now = clock.instant();
        for (GroupVoiceChat c : chats.findAllActive()) {
            for (GroupVoiceChatParticipant p : participants.findByChatIdOrderByJoinedAtAsc(c.getId())) {
                if (!groups.isMember(c.getGroupId(), p.getUserId())) drop(c, p.getUserId());
            }
            if (c.idleFor(EMPTY_TTL, now)) end(c, now, "empty");
        }
    }

    /** Remove one person without ending the chat; an emptied chat starts its idle clock. */
    private void drop(GroupVoiceChat chat, UUID userId) {
        Optional<GroupVoiceChatParticipant> p = participants.findByChatIdAndUserId(chat.getId(), userId);
        if (p.isEmpty()) return;
        participants.delete(p.get());
        participants.flush();
        if (participants.countByChatId(chat.getId()) == 0) chat.emptied(clock.instant());
        chats.save(chat);
        broadcast(chat, UPDATED, present(chat));
    }

    private void end(GroupVoiceChat chat, Instant now, String reason) {
        chat.end(now, reason);
        chats.save(chat);
        participants.deleteByChatId(chat.getId());
        metrics.counter("exiwave.voicechats.ended", "reason", reason).increment();
        broadcast(chat, ENDED, List.of());
    }

    private List<UUID> present(GroupVoiceChat chat) {
        return participants.findByChatIdOrderByJoinedAtAsc(chat.getId()).stream().map(GroupVoiceChatParticipant::getUserId).toList();
    }

    private void broadcast(GroupVoiceChat chat, String type, List<UUID> present) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("groupId", chat.getGroupId().toString());
        data.put("active", chat.isActive());
        data.put("participants", present.stream().map(UUID::toString).toList());
        for (UUID uid : groups.memberIds(chat.getGroupId())) frame(uid, type, data);
    }

    private void frame(UUID userId, String type, Object data) {
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(userId)) {
            events.publishEvent(new DomainEvents.RealtimeFrame(userId, d.getId(), type, data));
        }
    }

    @Override
    public String domain() { return "voicechats"; }

    @Override
    public void eraseUserData(UUID userId) { participants.deleteByUserId(userId); }
}
