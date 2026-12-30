package com.exiwave.connect.admin;

import com.exiwave.support.PersonPlaces;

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
 * the last SUPER_ADMIN cannot be removed.
 *
 * <p>23 Dec (owner, for safety): super administrators see every person's full phone number, username and location
 * (profile + approximate place of the last sign-in), and can restrict (suspend), remove (close now, erase after the
 * grace period) or delete an account at once. Platform admins still see masked numbers. Every list a super admin
 * opens and every action is audited.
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
    private final org.springframework.jdbc.core.JdbcTemplate jdbc;

    public AdminUserService(org.springframework.jdbc.core.JdbcTemplate jdbc, EntityManager em, ConnectRepositories.PlatformAdmins admins, ConnectRepositories.Members members, ConnectRepositories.Organizations orgs,
                            ConnectAccess access, AccountLifecycleService lifecycle, PhoneNumbers phones, AuditService audit, Clock clock) {
        this.jdbc = jdbc;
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
    @Transactional
    public PageResponse<AdminUserView> list(AuthenticatedUser me, String q, String state, String role, UUID orgId, int page, int size) {
        boolean sup = access.requirePlatform(me) == PlatformRole.SUPER_ADMIN;
        int sz = Math.min(Math.max(size, 1), 100), pg = Math.max(page, 0);
        CriteriaBuilder cb = em.getCriteriaBuilder();
        CriteriaQuery<User> cq = cb.createQuery(User.class);
        Root<User> u = cq.from(User.class);
        List<Predicate> ps = predicates(cb, u, q, state, role, orgId, sup);
        cq.where(ps.toArray(new Predicate[0])).orderBy(cb.desc(u.get("createdAt")));
        List<User> rows = em.createQuery(cq).setFirstResult(pg * sz).setMaxResults(sz).getResultList();
        CriteriaQuery<Long> cc = cb.createQuery(Long.class);
        Root<User> u2 = cc.from(User.class);
        cc.select(cb.count(u2)).where(predicates(cb, u2, q, state, role, orgId, sup).toArray(new Predicate[0]));
        long total = em.createQuery(cc).getSingleResult();
        List<AdminUserView> views = views(rows, sup);
        if (sup && !rows.isEmpty()) audit.record(me.userId(), me.deviceId(), "ADMIN_VIEWED_USER_DIRECTORY", "user", "list", "SUCCESS",
                "page " + pg + (q == null || q.isBlank() ? "" : ", search"));
        int pages = (int) Math.ceil(total / (double) sz);
        return new PageResponse<>(views, pg, sz, total, pages, pg + 1 < pages);
    }

    private List<Predicate> predicates(CriteriaBuilder cb, Root<User> u, String q, String state, String role, UUID orgId, boolean sup) {
        List<Predicate> ps = new ArrayList<>();
        ps.add(cb.notEqual(u.get("state"), com.exiwave.identity.UserState.DELETED));
        if (q != null && !q.isBlank()) {
            String t = q.trim();
            Predicate byName = cb.like(cb.lower(u.get("displayName")), "%" + t.toLowerCase().replace("%", "") + "%");
            String hash = null;
            if (t.replaceAll("[\\s()-]", "").matches("\\+\\d{8,15}")) {
                try { hash = phones.hash(phones.normalize(t).e164()); } catch (RuntimeException ignored) { }
            }
            Predicate p = hash == null ? byName : cb.or(byName, cb.equal(u.get("phoneHash"), hash));
            // 23 Dec: by username (with or without @), and for super admins by part of the number (4+ digits)
            String handle = t.startsWith("@") ? t.substring(1) : t;
            if (handle.matches("[A-Za-z0-9._]{2,32}")) p = cb.or(p, cb.like(cb.lower(u.get("username")), "%" + handle.toLowerCase() + "%"));
            String digits = t.replaceAll("[\\s()+-]", "");
            if (sup && hash == null && digits.matches("\\d{4,15}")) p = cb.or(p, cb.like(u.get("phoneE164"), "%" + digits + "%"));
            ps.add(p);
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
        boolean sup = access.requirePlatform(me) == PlatformRole.SUPER_ADMIN;
        User u = em.find(User.class, userId);
        if (u == null) throw ApiException.notFound("User");
        return views(List.of(u), sup).get(0);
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
        return views(List.of(u), true).get(0);
    }

    public AdminUserView suspend(AuthenticatedUser me, UUID userId, SuspendUser req) {
        access.requireSuperAdmin(me);
        if (userId.equals(me.userId())) throw ApiException.badRequest("You cannot suspend your own account.");
        lifecycle.suspend(userId, req.suspended(), "by admin " + me.userId() + (req.reason() == null ? "" : ": " + req.reason()));
        audit.record(me.userId(), me.deviceId(), req.suspended() ? "ACCOUNT_SUSPENDED_BY_ADMIN" : "ACCOUNT_UNSUSPENDED_BY_ADMIN", "user", userId.toString(), "SUCCESS", req.reason());
        return get(me, userId);
    }

    /** Remove: closes the account now; erased after the grace period unless reinstated (Reinstate = suspend(false)). */
    public AdminUserView remove(AuthenticatedUser me, UUID userId, RemoveUser req) {
        access.requireSuperAdmin(me);
        User u = target(me, userId);
        if (u.getState() == com.exiwave.identity.UserState.DELETION_REQUESTED) throw ApiException.invalidState("This account is already being removed.");
        lifecycle.removeByAdmin(userId, "by admin " + me.userId() + ": " + req.reason());
        audit.record(me.userId(), me.deviceId(), "ACCOUNT_REMOVED_BY_ADMIN", "user", userId.toString(), "SUCCESS", req.reason());
        return get(me, userId);
    }

    /** Delete now: erases the account at once. Can't be undone; needs the word DELETE typed. */
    public void deleteNow(AuthenticatedUser me, UUID userId, DeleteUser req) {
        access.requireSuperAdmin(me);
        if (!"DELETE".equals(req.confirm())) throw ApiException.badRequest("Type DELETE to confirm.");
        target(me, userId);
        audit.record(me.userId(), me.deviceId(), "ACCOUNT_DELETED_BY_ADMIN", "user", userId.toString(), "SUCCESS", req.reason());
        lifecycle.purge(userId);
    }

    /** People an admin may remove or delete: not themselves, not staff (take the role away first), not business accounts. */
    private User target(AuthenticatedUser me, UUID userId) {
        if (userId.equals(me.userId())) throw ApiException.badRequest("You cannot remove your own account here.");
        User u = em.find(User.class, userId);
        if (u == null || u.getState() == com.exiwave.identity.UserState.DELETED) throw ApiException.notFound("User");
        if (admins.findById(userId).isPresent()) throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, "Take away their platform role first.");
        if (u.getAccountType() == com.exiwave.identity.AccountType.BUSINESS)
            throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, "This is a business account — manage it from Businesses.");
        return u;
    }

    private long superAdmins() {
        return admins.findAll().stream().filter(a -> a.getRole() == PlatformRole.SUPER_ADMIN).count();
    }

    private List<AdminUserView> views(List<User> users, boolean sup) {
        List<UUID> ids = users.stream().map(User::getId).toList();
        Map<UUID, PlatformRole> roles = new HashMap<>();
        admins.findAllById(ids).forEach(a -> roles.put(a.getUserId(), a.getRole()));
        Map<UUID, List<OrgMember>> mem = new HashMap<>();
        for (OrgMember m : members.findByUserIdIn(ids)) if (m.isActive()) mem.computeIfAbsent(m.getUserId(), k -> new ArrayList<>()).add(m);
        Map<UUID, Organization> orgById = new HashMap<>();
        orgs.findByIdIn(mem.values().stream().flatMap(List::stream).map(OrgMember::getOrgId).distinct().toList()).forEach(o -> orgById.put(o.getId(), o));
        Map<UUID, Object[]> signIn = new HashMap<>();
        Map<UUID, java.time.Instant> active = new HashMap<>();
        if (!ids.isEmpty()) {
            String in = String.join(",", Collections.nCopies(ids.size(), "?"));
            jdbc.query("select distinct on (user_id) user_id, city, region, country, created_at from login_event where user_id in (" + in + ") order by user_id, created_at desc",
                    rs -> { signIn.put(rs.getObject(1, UUID.class), new Object[] { place(rs.getString(2), rs.getString(3), rs.getString(4)), rs.getTimestamp(5).toInstant() }); }, ids.toArray());
            jdbc.query("select user_id, max(last_seen_at) from device where user_id in (" + in + ") group by user_id",
                    rs -> { if (rs.getTimestamp(2) != null) active.put(rs.getObject(1, UUID.class), rs.getTimestamp(2).toInstant()); }, ids.toArray());
        }
        Map<UUID, PersonPlaces.Person> placesById = sup && personPlaces != null ? personPlaces.of(ids) : Map.of();
        java.time.Duration grace = lifecycleGrace();
        return users.stream().map(u -> {
            UserRef ref = UserDirectory.ref(u);
            List<MembershipView> ms = mem.getOrDefault(u.getId(), List.of()).stream().filter(m -> orgById.containsKey(m.getOrgId()))
                    .map(m -> MemberService.membership(orgById.get(m.getOrgId()), m.getRole(), null)).toList();
            Object[] si = signIn.get(u.getId());
            // 30 Dec: app sign-ins reach the API directly, so the CloudFront place is usually empty — use the phone's
            // GPS (when allowed) or the sign-in's IP instead (super admins only, as before).
            PersonPlaces.Person pp = sup ? placesById.get(u.getId()) : null;
            String signInPlace = pp != null && pp.signInPlace() != null ? pp.signInPlace() : si == null ? null : (String) si[0];
            String profile = place(u.getCity(), u.getStateRegion(), u.getCountry());
            if (profile == null && u.getPhoneRegion() != null) profile = "Number from " + u.getPhoneRegion();
            java.time.Instant removal = u.getState() == com.exiwave.identity.UserState.DELETION_REQUESTED && u.getDeletionRequestedAt() != null && grace != null
                    ? u.getDeletionRequestedAt().plus(grace) : null;
            return new AdminUserView(u.getId(), ref.displayName(), ref.phoneHint(), u.getState().name(), roles.get(u.getId()), ms, u.getCreatedAt(),
                    sup ? u.getPhoneE164() : null, u.getUsername(), u.getAccountType().name(), profile,
                    signInPlace, si == null ? null : (java.time.Instant) si[1], active.get(u.getId()), removal);
        }).toList();
    }

    @org.springframework.beans.factory.annotation.Value("${exiwave.retention.deletion-grace:P30D}") private java.time.Duration deletionGrace;
    @org.springframework.beans.factory.annotation.Autowired(required = false) private PersonPlaces personPlaces;
    private java.time.Duration lifecycleGrace() { return deletionGrace; }

    private static String place(String city, String region, String country) {
        String p = String.join(", ", java.util.stream.Stream.of(city, region, country).filter(x -> x != null && !x.isBlank()).toList());
        return p.isEmpty() ? null : p;
    }
}
