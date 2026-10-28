package com.exiwave.connect.admin;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.org.MemberService;
import com.exiwave.connect.web.ConnectDtos.*;
import com.exiwave.identity.AccountLifecycleService;
import com.exiwave.identity.PhoneNumbers;
import com.exiwave.identity.User;
import jakarta.persistence.EntityManager;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.*;

/**
 * Admin Console → Users & Roles. Platform roles and account suspension are SUPER_ADMIN-only and audited;
 * the last SUPER_ADMIN cannot be removed. Phone numbers are never returned in full.
 */
@Service
public class AdminUserService {
    private final EntityManager em;
    private final ConnectRepositories.PlatformAdmins admins;
    private final ConnectRepositories.Members members;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectAccess access;
    private final AccountLifecycleService lifecycle;
    private final PhoneNumbers phones;
    private final AuditService audit;
    private final Clock clock;

    public AdminUserService(EntityManager em, ConnectRepositories.PlatformAdmins admins, ConnectRepositories.Members members, ConnectRepositories.Organizations orgs,
                            ConnectAccess access, AccountLifecycleService lifecycle, PhoneNumbers phones, AuditService audit, Clock clock) {
        this.em = em;
        this.admins = admins;
        this.members = members;
        this.orgs = orgs;
        this.access = access;
        this.lifecycle = lifecycle;
        this.phones = phones;
        this.audit = audit;
        this.clock = clock;
    }

    /** Search by name, or by a full phone number (matched on the identity hash). {@code role=PLATFORM} lists platform admins only. */
    @Transactional(readOnly = true)
    public PageResponse<AdminUserView> list(AuthenticatedUser me, String q, String state, String role, UUID orgId, int page, int size) {
        access.requirePlatform(me);
        int sz = Math.min(Math.max(size, 1), 100), pg = Math.max(page, 0);
        CriteriaBuilder cb = em.getCriteriaBuilder();
        CriteriaQuery<User> cq = cb.createQuery(User.class);
        Root<User> u = cq.from(User.class);
        List<Predicate> ps = predicates(cb, u, q, state, role, orgId);
        cq.where(ps.toArray(new Predicate[0])).orderBy(cb.desc(u.get("createdAt")));
        List<User> rows = em.createQuery(cq).setFirstResult(pg * sz).setMaxResults(sz).getResultList();
        CriteriaQuery<Long> cc = cb.createQuery(Long.class);
        Root<User> u2 = cc.from(User.class);
        cc.select(cb.count(u2)).where(predicates(cb, u2, q, state, role, orgId).toArray(new Predicate[0]));
        long total = em.createQuery(cc).getSingleResult();
        List<AdminUserView> views = views(rows);
        int pages = (int) Math.ceil(total / (double) sz);
        return new PageResponse<>(views, pg, sz, total, pages, pg + 1 < pages);
    }

    private List<Predicate> predicates(CriteriaBuilder cb, Root<User> u, String q, String state, String role, UUID orgId) {
        List<Predicate> ps = new ArrayList<>();
        ps.add(cb.notEqual(u.get("state"), com.exiwave.identity.UserState.DELETED));
        if (q != null && !q.isBlank()) {
            String t = q.trim();
            Predicate byName = cb.like(cb.lower(u.get("displayName")), "%" + t.toLowerCase().replace("%", "") + "%");
            String hash = null;
            if (t.replaceAll("[\\s()-]", "").matches("\\+\\d{8,15}")) {
                try { hash = phones.hash(phones.normalize(t).e164()); } catch (RuntimeException ignored) { }
            }
            ps.add(hash == null ? byName : cb.or(byName, cb.equal(u.get("phoneHash"), hash)));
        }
        if (state != null && !state.isBlank()) {
            try { ps.add(cb.equal(u.get("state"), com.exiwave.identity.UserState.valueOf(state))); } catch (IllegalArgumentException e) { throw ApiException.badRequest("Unknown state."); }
        }
        if ("PLATFORM".equalsIgnoreCase(role)) {
            var sub = cb.createQuery().subquery(UUID.class);
            var pa = sub.from(PlatformAdmin.class);
            sub.select(pa.get("userId"));
            ps.add(u.get("id").in(sub));
        }
        if (orgId != null) {
            var sub = cb.createQuery().subquery(UUID.class);
            var m = sub.from(OrgMember.class);
            sub.select(m.get("userId")).where(cb.equal(m.get("orgId"), orgId), cb.equal(m.get("status"), MemberStatus.ACTIVE));
            ps.add(u.get("id").in(sub));
        }
        return ps;
    }

    @Transactional(readOnly = true)
    public AdminUserView get(AuthenticatedUser me, UUID userId) {
        access.requirePlatform(me);
        User u = em.find(User.class, userId);
        if (u == null) throw ApiException.notFound("User");
        return views(List.of(u)).get(0);
    }

    @Transactional
    public AdminUserView setPlatformRole(AuthenticatedUser me, UUID userId, PlatformRole role) {
        access.requireSuperAdmin(me);
        User u = em.find(User.class, userId);
        if (u == null) throw ApiException.notFound("User");
        Optional<PlatformAdmin> current = admins.findById(userId);
        if (current.isPresent() && current.get().getRole() == PlatformRole.SUPER_ADMIN && role != PlatformRole.SUPER_ADMIN && superAdmins() <= 1)
            throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, "The platform must keep at least one super administrator.");
        if (role == null) current.ifPresent(admins::delete);
        else if (current.isPresent()) { current.get().setRole(role, me.userId(), clock.instant()); admins.save(current.get()); }
        else admins.save(new PlatformAdmin(userId, role, me.userId(), clock.instant()));
        audit.record(me.userId(), me.deviceId(), role == null ? "PLATFORM_ROLE_REVOKED" : "PLATFORM_ROLE_GRANTED", "user", userId.toString(), "SUCCESS",
                current.map(c -> c.getRole().name()).orElse("none") + "->" + (role == null ? "none" : role.name()));
        return views(List.of(u)).get(0);
    }

    public AdminUserView suspend(AuthenticatedUser me, UUID userId, SuspendUser req) {
        access.requireSuperAdmin(me);
        if (userId.equals(me.userId())) throw ApiException.badRequest("You cannot suspend your own account.");
        lifecycle.suspend(userId, req.suspended(), "by admin " + me.userId() + (req.reason() == null ? "" : ": " + req.reason()));
        audit.record(me.userId(), me.deviceId(), req.suspended() ? "ACCOUNT_SUSPENDED_BY_ADMIN" : "ACCOUNT_UNSUSPENDED_BY_ADMIN", "user", userId.toString(), "SUCCESS", req.reason());
        return get(me, userId);
    }

    private long superAdmins() {
        return admins.findAll().stream().filter(a -> a.getRole() == PlatformRole.SUPER_ADMIN).count();
    }

    private List<AdminUserView> views(List<User> users) {
        List<UUID> ids = users.stream().map(User::getId).toList();
        Map<UUID, PlatformRole> roles = new HashMap<>();
        admins.findAllById(ids).forEach(a -> roles.put(a.getUserId(), a.getRole()));
        Map<UUID, List<OrgMember>> mem = new HashMap<>();
        for (OrgMember m : members.findByUserIdIn(ids)) if (m.isActive()) mem.computeIfAbsent(m.getUserId(), k -> new ArrayList<>()).add(m);
        Map<UUID, Organization> orgById = new HashMap<>();
        orgs.findByIdIn(mem.values().stream().flatMap(List::stream).map(OrgMember::getOrgId).distinct().toList()).forEach(o -> orgById.put(o.getId(), o));
        return users.stream().map(u -> {
            UserRef ref = UserDirectory.ref(u);
            List<MembershipView> ms = mem.getOrDefault(u.getId(), List.of()).stream().filter(m -> orgById.containsKey(m.getOrgId()))
                    .map(m -> MemberService.membership(orgById.get(m.getOrgId()), m.getRole(), null)).toList();
            return new AdminUserView(u.getId(), ref.displayName(), ref.phoneHint(), u.getState().name(), roles.get(u.getId()), ms, u.getCreatedAt());
        }).toList();
    }
}
