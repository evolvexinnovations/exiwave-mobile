package com.exiwave.calls.group;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupRepositories;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Group voice/video calls on LiveKit. One ACTIVE call per group; any member can start it (everyone
 * else gets a ringing push + realtime frame), join while it's active, and leave. When the last
 * participant leaves — or nobody has been in it for a while — the call ends and members are told.
 * Media never touches this server; LiveKit relays it. Room name = "gcall-<callId>".
 */
@Service
public class GroupCallService {
    public record ParticipantView(UUID userId, Instant joinedAt, boolean present) {}
    public record GroupCallView(UUID id, UUID groupId, UUID startedBy, String media, String state, Instant createdAt, Instant endedAt,
                                List<ParticipantView> participants, int presentCount) {}
    public record JoinResult(GroupCallView call, LiveKitAccess livekit) {}

    private static final Duration EMPTY_CALL_TTL = Duration.ofMinutes(2);
    private static final Duration MAX_DURATION = Duration.ofHours(6);

    private final GroupCallRepositories.Calls calls;
    private final GroupCallRepositories.Participants participants;
    private final GroupRepositories.Members members;
    private final DeviceRepository devices;
    private final CallService callService;
    private final ApplicationEventPublisher events;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final Clock clock;
    private final MeterRegistry metrics;

    public GroupCallService(GroupCallRepositories.Calls calls, GroupCallRepositories.Participants participants, GroupRepositories.Members members,
                            DeviceRepository devices, CallService callService, ApplicationEventPublisher events, RateLimiter rateLimiter,
                            AuditService audit, Clock clock, MeterRegistry metrics) {
        this.calls = calls; this.participants = participants; this.members = members; this.devices = devices; this.callService = callService;
        this.events = events; this.rateLimiter = rateLimiter; this.audit = audit; this.clock = clock; this.metrics = metrics;
    }

    static final String ADMINS_ONLY = "Only admins can start calls in this group.";
    private com.exiwave.groups.GroupMembershipQuery groupQuery;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setGroupQuery(com.exiwave.groups.GroupMembershipQuery groupQuery) { this.groupQuery = groupQuery; }

    private void requireMember(UUID groupId, UUID userId) {
        if (members.findByGroupIdAndUserId(groupId, userId).isEmpty()) throw ApiException.forbidden("You are not in this group.");
    }

    /** Start (or return the already-active) call for a group and join it. */
    @Transactional
    public JoinResult start(AuthenticatedUser me, UUID groupId, String media) {
        rateLimiter.check("gcall:start:" + me.userId(), 20, Duration.ofMinutes(10));
        requireMember(groupId, me.userId());
        if (!callService.livekitEnabled()) throw ApiException.invalidState("Group calls are not available right now.");
        Instant now = clock.instant();
        Optional<GroupCall> existing = calls.findFirstByGroupIdAndStateOrderByCreatedAtDesc(groupId, GroupCall.State.ACTIVE);
        // 30 Dec (tester row 16): when only admins can send messages, only admins can start a call (members can still join one).
        if (existing.isEmpty() && groupQuery != null && !groupQuery.canPost(groupId, me.userId())) throw ApiException.forbidden(ADMINS_ONLY);
        GroupCall call = existing.orElseGet(() -> calls.save(new GroupCall(groupId, me.userId(), media, now)));
        boolean fresh = existing.isEmpty();
        JoinResult r = join(me, call.getId());
        if (fresh) {
            metrics.counter("exiwave.groupcalls.started", "media", media).increment();
            audit.success(me.userId(), me.deviceId(), "GROUP_CALL_STARTED", "group", groupId.toString());
            Map<String, String> data = Map.of("callId", call.getId().toString(), "groupId", groupId.toString(),
                    "starterId", me.userId().toString(), "media", media);
            for (UUID uid : members.memberIds(groupId)) {
                if (uid.equals(me.userId())) continue;
                for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(uid)) {
                    events.publishEvent(new DomainEvents.RealtimeFrame(uid, d.getId(), "call.group-incoming", data));
                }
                events.publishEvent(new DomainEvents.PushRequested(uid, null, "call.group", "gcall:" + call.getId() + ":" + uid, data, true, false));
            }
        }
        return r;
    }

    @Transactional
    public JoinResult join(AuthenticatedUser me, UUID callId) {
        GroupCall call = calls.findById(callId).orElseThrow(() -> ApiException.notFound("Call"));
        requireMember(call.getGroupId(), me.userId());
        if (!call.isActive()) throw ApiException.invalidState("This call has ended.");
        Instant now = clock.instant();
        GroupCallParticipant p = participants.findByCallIdAndUserId(callId, me.userId())
                .map(x -> { x.rejoin(now); return x; })
                .orElseGet(() -> new GroupCallParticipant(callId, me.userId(), now));
        participants.save(p);
        call.notePeak((int) participants.countByCallIdAndLeftAtIsNull(callId));
        calls.save(call);
        broadcast(call, "call.group-updated");
        // 30 Dec (owner: "if i pick call in laptop ie exiwave web ring should stop in mobile, if i pick in mobile it should
        // stop in web"): my other devices stop ringing for this call - over the socket, and by push for a phone whose app
        // is in the background or closed (its ringing screen is shown by the push).
        Map<String, String> stop = Map.of("callId", callId.toString(), "groupId", call.getGroupId().toString());
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId())) {
            if (d.getId() == null || d.getId().equals(me.deviceId())) continue;
            events.publishEvent(new DomainEvents.RealtimeFrame(me.userId(), d.getId(), "call.answered-elsewhere", stop));
            events.publishEvent(new DomainEvents.PushRequested(me.userId(), d.getId(), "call.cancelled", "gcall:" + callId + ":answered:" + d.getId(), stop, true, true));
        }
        return new JoinResult(view(call), callService.mintLiveKit("gcall-" + call.getId(), me.userId().toString()));
    }

    @Transactional
    public GroupCallView leave(AuthenticatedUser me, UUID callId) {
        GroupCall call = calls.findById(callId).orElseThrow(() -> ApiException.notFound("Call"));
        Instant now = clock.instant();
        participants.findByCallIdAndUserId(callId, me.userId()).ifPresent(p -> { p.leave(now); participants.save(p); });
        if (call.isActive() && participants.countByCallIdAndLeftAtIsNull(callId) == 0) {
            end(call, now, "last_left");
        } else {
            broadcast(call, "call.group-updated");
        }
        return view(call);
    }

    /** Explicit end-for-everyone by the starter or a group admin. */
    @Transactional
    public GroupCallView endForAll(AuthenticatedUser me, UUID callId) {
        GroupCall call = calls.findById(callId).orElseThrow(() -> ApiException.notFound("Call"));
        boolean admin = members.findByGroupIdAndUserId(call.getGroupId(), me.userId()).map(m -> m.getRole() != com.exiwave.groups.GroupMember.Role.MEMBER).orElse(false);
        if (!call.getStartedBy().equals(me.userId()) && !admin) throw ApiException.forbidden("Only the starter or an admin can end the call for everyone.");
        if (call.isActive()) end(call, clock.instant(), "ended_by_" + (admin ? "admin" : "starter"));
        return view(call);
    }

    @Transactional(readOnly = true)
    public Optional<GroupCallView> current(AuthenticatedUser me, UUID groupId) {
        requireMember(groupId, me.userId());
        return calls.findFirstByGroupIdAndStateOrderByCreatedAtDesc(groupId, GroupCall.State.ACTIVE).map(this::view);
    }

    @Transactional(readOnly = true)
    public GroupCallView get(AuthenticatedUser me, UUID callId) {
        GroupCall call = calls.findById(callId).orElseThrow(() -> ApiException.notFound("Call"));
        requireMember(call.getGroupId(), me.userId());
        return view(call);
    }

    /** Housekeeping: end calls that have been empty for a while or ran past the max duration. */
    @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT30S")
    @Transactional
    public void sweep() {
        Instant now = clock.instant();
        for (GroupCall c : calls.findActiveOlderThan(now.minus(EMPTY_CALL_TTL))) {
            if (participants.countByCallIdAndLeftAtIsNull(c.getId()) == 0) end(c, now, "empty");
            else if (c.getCreatedAt().plus(MAX_DURATION).isBefore(now)) end(c, now, "max_duration");
        }
    }

    private void end(GroupCall call, Instant now, String reason) {
        call.end(now);
        calls.save(call);
        for (GroupCallParticipant p : participants.findByCallId(call.getId())) if (p.isPresent()) { p.leave(now); participants.save(p); }
        metrics.counter("exiwave.groupcalls.ended", "reason", reason).increment();
        broadcast(call, "call.group-ended");
    }

    private void broadcast(GroupCall call, String type) {
        GroupCallView v = view(call);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("callId", call.getId().toString());
        data.put("groupId", call.getGroupId().toString());
        data.put("media", call.getMedia());
        data.put("presentCount", v.presentCount());
        data.put("participants", v.participants().stream().filter(ParticipantView::present).map(p -> p.userId().toString()).toList());
        for (UUID uid : members.memberIds(call.getGroupId())) {
            for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(uid)) {
                events.publishEvent(new DomainEvents.RealtimeFrame(uid, d.getId(), type, data));
            }
        }
    }

    GroupCallView view(GroupCall c) {
        List<ParticipantView> ps = participants.findByCallId(c.getId()).stream()
                .map(p -> new ParticipantView(p.getUserId(), p.getJoinedAt(), p.isPresent())).toList();
        int present = (int) ps.stream().filter(ParticipantView::present).count();
        return new GroupCallView(c.getId(), c.getGroupId(), c.getStartedBy(), c.getMedia(), c.getState().name(), c.getCreatedAt(), c.getEndedAt(), ps, present);
    }
}
