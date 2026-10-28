package com.exiwave.connect.admin;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditEvent;
import com.exiwave.common.audit.AuditEventRepository;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.web.ConnectDtos.AuditView;
import com.exiwave.connect.web.ConnectDtos.UserRef;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;

/** Read-only access to the audit trail (there is no API that edits or deletes audit events). */
@Service
public class AuditQueryService {
    public record Filter(UUID orgId, String action, String outcome, UUID actorId, Instant from, Instant to, boolean securityOnly) {}

    private final AuditEventRepository events;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectAccess access;
    private final UserDirectory directory;

    public AuditQueryService(AuditEventRepository events, ConnectRepositories.Organizations orgs, ConnectAccess access, UserDirectory directory) {
        this.events = events;
        this.orgs = orgs;
        this.access = access;
        this.directory = directory;
    }

    @Transactional(readOnly = true)
    public PageResponse<AuditView> org(AuthenticatedUser me, UUID orgId, Filter f, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.AUDIT_VIEW);
        return page(new Filter(ctx.orgId(), f.action(), f.outcome(), f.actorId(), f.from(), f.to(), f.securityOnly()), page, size);
    }

    @Transactional(readOnly = true)
    public PageResponse<AuditView> platform(AuthenticatedUser me, Filter f, int page, int size) {
        access.requirePlatform(me);
        return page(f, page, size);
    }

    PageResponse<AuditView> page(Filter f, int page, int size) {
        Page<AuditEvent> p = events.findAll(spec(f), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 200), Sort.by(Sort.Direction.DESC, "occurredAt")));
        return new PageResponse<>(views(p.getContent()), p.getNumber(), p.getSize(), p.getTotalElements(), p.getTotalPages(), p.hasNext());
    }

    public List<AuditView> views(List<AuditEvent> list) {
        Map<UUID, UserRef> refs = directory.refs(list.stream().map(AuditEvent::getActorUserId).toList());
        Map<UUID, String> names = new HashMap<>();
        orgs.findByIdIn(list.stream().map(AuditEvent::getOrgId).filter(Objects::nonNull).distinct().toList()).forEach(o -> names.put(o.getId(), o.getName()));
        return list.stream().map(e -> new AuditView(e.getId(), e.getOccurredAt(), refs.get(e.getActorUserId()), e.getAction(), e.getTargetType(), e.getTargetId(),
                e.getOutcome(), e.getMetadata(), e.getOrgId(), names.get(e.getOrgId()), e.getRequestId())).toList();
    }

    static Specification<AuditEvent> spec(Filter f) {
        return (r, q, cb) -> {
            List<jakarta.persistence.criteria.Predicate> p = new ArrayList<>();
            if (f.orgId() != null) p.add(cb.equal(r.get("orgId"), f.orgId()));
            if (f.action() != null && !f.action().isBlank()) p.add(cb.like(r.get("action"), f.action().trim().toUpperCase().replace("%", "") + "%"));
            if (f.outcome() != null && !f.outcome().isBlank()) p.add(cb.equal(r.get("outcome"), f.outcome().trim().toUpperCase()));
            if (f.actorId() != null) p.add(cb.equal(r.get("actorUserId"), f.actorId()));
            if (f.from() != null) p.add(cb.greaterThanOrEqualTo(r.get("occurredAt"), f.from()));
            if (f.to() != null) p.add(cb.lessThan(r.get("occurredAt"), f.to()));
            if (f.securityOnly()) p.add(cb.or(cb.equal(r.get("outcome"), "DENIED"), cb.like(r.get("action"), "AUTH_%"), cb.like(r.get("action"), "%SECRET%"),
                    cb.like(r.get("action"), "API_KEY_%"), cb.like(r.get("action"), "PLATFORM_%"), cb.like(r.get("action"), "ACCOUNT_%"), cb.like(r.get("action"), "SESSION%")));
            return cb.and(p.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
    }
}
