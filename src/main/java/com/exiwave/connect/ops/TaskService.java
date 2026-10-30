package com.exiwave.connect.ops;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectNotification;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.ConnectTask;
import com.exiwave.connect.web.ConnectDtos.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

/** Review tasks / support tickets opened by workflows, and the notifications workflows sent. */
@Service
public class TaskService {
    private final ConnectRepositories.Tasks tasks;
    private final ConnectRepositories.Requests requests;
    private final ConnectRepositories.Notifications notifications;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectAccess access;
    private final UserDirectory directory;
    private final AuditService audit;
    private final Clock clock;
    private final ConnectRepositories.Conversations conversations;

    public TaskService(ConnectRepositories.Tasks tasks, ConnectRepositories.Requests requests, ConnectRepositories.Notifications notifications,
                       ConnectRepositories.Organizations orgs, ConnectAccess access, UserDirectory directory, AuditService audit, Clock clock,
                       ConnectRepositories.Conversations conversations) {
        this.conversations = conversations;
        this.tasks = tasks;
        this.requests = requests;
        this.notifications = notifications;
        this.orgs = orgs;
        this.access = access;
        this.directory = directory;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public PageResponse<TaskView> list(AuthenticatedUser me, UUID orgId, TaskStatus status, TaskKind kind, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        var p = tasks.findAll((r, q, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            ps.add(cb.equal(r.get("orgId"), ctx.orgId()));
            if (status != null) ps.add(cb.equal(r.get("status"), status));
            if (kind != null) ps.add(cb.equal(r.get("kind"), kind));
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt")));
        Map<UUID, UserRef> refs = directory.refs(p.getContent().stream().map(ConnectTask::getResolvedBy).toList());
        return PageResponse.from(p, t -> view(t, refs.get(t.getResolvedBy())));
    }

    /** Resolving a review task can also decide the linked application (APPROVED / REJECTED …). */
    @Transactional
    public TaskView resolve(AuthenticatedUser me, UUID orgId, UUID taskId, ResolveTask req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        ConnectTask t = tasks.findByIdAndOrgId(taskId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Task"));
        if (t.getStatus() == TaskStatus.RESOLVED) throw ApiException.invalidState("The task is already resolved.");
        Instant now = clock.instant();
        t.setStatus(TaskStatus.RESOLVED).setResolution(req.resolution().trim()).setResolvedBy(me.userId()).setUpdatedAt(now);
        tasks.save(t);
        if (req.requestStatus() != null && t.getRequestId() != null) requests.findByIdAndOrgId(t.getRequestId(), ctx.orgId()).ifPresent(r -> {
            r.setStatus(req.requestStatus()).setStatusNote(req.resolution().trim().length() > 300 ? req.resolution().trim().substring(0, 300) : req.resolution().trim()).setUpdatedAt(now);
            requests.save(r);
        });
        // A resolved chat handoff hands the chat back to the bot: the customer's next message is routed normally.
        conversations.findHandoffByTask(t.getId()).ifPresent(c -> conversations.save(c.close(ConversationStatus.CLOSED, "RESOLVED", now)));
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "TASK_RESOLVED", "task", taskId.toString(), "SUCCESS", req.requestStatus() == null ? null : "request " + req.requestStatus());
        return view(t, directory.ref(me.userId()));
    }

    @Transactional(readOnly = true)
    public PageResponse<NotificationView> notifications(AuthenticatedUser me, UUID orgId, NotificationChannel channel, NotificationStatus status, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_VIEW);
        var p = notifications.findAll((r, q, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            ps.add(cb.equal(r.get("orgId"), ctx.orgId()));
            if (channel != null) ps.add(cb.equal(r.get("channel"), channel));
            if (status != null) ps.add(cb.equal(r.get("status"), status));
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt")));
        String orgName = ctx.org().getName();
        return PageResponse.from(p, n -> notification(n, orgName, true));
    }

    /** Admin Console: messages across organizations. */
    @Transactional(readOnly = true)
    public PageResponse<NotificationView> adminNotifications(AuthenticatedUser me, NotificationChannel channel, NotificationStatus status, int page, int size) {
        access.requirePlatform(me);
        var p = notifications.findAll((r, q, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            if (channel != null) ps.add(cb.equal(r.get("channel"), channel));
            if (status != null) ps.add(cb.equal(r.get("status"), status));
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt")));
        Map<UUID, String> names = new HashMap<>();
        orgs.findByIdIn(p.getContent().stream().map(ConnectNotification::getOrgId).distinct().toList()).forEach(o -> names.put(o.getId(), o.getName()));
        return PageResponse.from(p, n -> notification(n, names.get(n.getOrgId()), true));
    }

    /** The signed-in user's in-app inbox (messages workflows sent to them). */
    @Transactional(readOnly = true)
    public PageResponse<NotificationView> inbox(AuthenticatedUser me, int page, int size) {
        var p = notifications.findByRecipientUserIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100)));
        Map<UUID, String> names = new HashMap<>();
        orgs.findByIdIn(p.getContent().stream().map(ConnectNotification::getOrgId).distinct().toList()).forEach(o -> names.put(o.getId(), o.getName()));
        return PageResponse.from(p, n -> notification(n, names.get(n.getOrgId()), false));
    }

    @Transactional
    public void markRead(AuthenticatedUser me, UUID id) {
        ConnectNotification n = notifications.findByIdAndRecipientUserId(id, me.userId()).orElseThrow(() -> ApiException.notFound("Notification"));
        if (n.getReadAt() == null) { n.setReadAt(clock.instant()); notifications.save(n); }
    }

    static TaskView view(ConnectTask t, UserRef by) {
        return new TaskView(t.getId(), t.getKind(), t.getTitle(), t.getDetails(), t.getPriority(), t.getStatus(), t.getResolution(), t.getExecutionId(),
                t.getRequestId(), by, t.getCreatedAt(), t.getUpdatedAt());
    }

    static NotificationView notification(ConnectNotification n, String orgName, boolean internal) {
        return new NotificationView(n.getId(), n.getChannel(), internal ? n.getRecipient() : null, n.getSubject(), n.getBody(), n.getStatus(),
                internal ? n.getDetail() : null, internal ? n.getExecutionId() : null, n.getReadAt(), n.getCreatedAt(), orgName);
    }
}
