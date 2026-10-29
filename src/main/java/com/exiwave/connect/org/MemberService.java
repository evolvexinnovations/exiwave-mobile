package com.exiwave.connect.org;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.web.ConnectDtos.*;
import com.exiwave.identity.PhoneNumbers;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Organization membership: invitations by phone number (accepted by the invitee after OTP sign-in),
 * role changes and access revocation. The last ORG_ADMIN can never be removed or demoted.
 */
@Service
public class MemberService {
    private static final Duration INVITE_TTL = Duration.ofDays(7);

    private final ConnectRepositories.Members members;
    private final ConnectRepositories.Invitations invitations;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectAccess access;
    private final UserRepository users;
    private final PhoneNumbers phones;
    private final UserDirectory directory;
    private final AuditService audit;
    private final Clock clock;

    public MemberService(ConnectRepositories.Members members, ConnectRepositories.Invitations invitations, ConnectRepositories.Organizations orgs,
                         ConnectAccess access, UserRepository users, PhoneNumbers phones, UserDirectory directory, AuditService audit, Clock clock) {
        this.members = members;
        this.invitations = invitations;
        this.orgs = orgs;
        this.access = access;
        this.users = users;
        this.phones = phones;
        this.directory = directory;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public ConnectMe me(AuthenticatedUser me) {
        PlatformRole platform = access.platformRole(me.userId()).orElse(null);
        List<OrgMember> mine = members.findByUserIdAndStatus(me.userId(), MemberStatus.ACTIVE);
        Map<UUID, Organization> byId = new HashMap<>();
        orgs.findByIdIn(mine.stream().map(OrgMember::getOrgId).toList()).forEach(o -> byId.put(o.getId(), o));
        List<MembershipView> views = mine.stream().filter(m -> byId.containsKey(m.getOrgId()) && byId.get(m.getOrgId()).getStatus() != OrgStatus.ARCHIVED)
                .map(m -> membership(byId.get(m.getOrgId()), m.getRole(), platform)).sorted(Comparator.comparing(MembershipView::orgName)).toList();
        User u = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        int pending = u.getPhoneHash() == null ? 0 : (int) invitations.findByPhoneHashAndStatus(u.getPhoneHash(), InvitationStatus.PENDING).stream()
                .filter(i -> i.isPending(clock.instant())).count();
        return new ConnectMe(me.userId(), UserDirectory.ref(u).displayName(), platform, views, pending);
    }

    public static MembershipView membership(Organization o, OrgRole role, PlatformRole platform) {
        Set<Permission> perms = EnumSet.noneOf(Permission.class);
        if (role != null) perms.addAll(Permission.of(role));
        if (platform == PlatformRole.SUPER_ADMIN) perms.addAll(Permission.superAdmin());
        else if (platform == PlatformRole.PLATFORM_ADMIN) perms.addAll(Permission.platformAdmin());
        return new MembershipView(o.getId(), o.getName(), o.getSlug(), o.getCategory(), o.getStatus(), role, perms.stream().map(Enum::name).sorted().toList());
    }

    @Transactional(readOnly = true)
    public PageResponse<MemberView> list(AuthenticatedUser me, UUID orgId, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_VIEW);
        var p = members.findByOrgIdAndStatusOrderByCreatedAt(ctx.orgId(), MemberStatus.ACTIVE, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 200)));
        Map<UUID, UserRef> refs = directory.refs(p.getContent().stream().map(OrgMember::getUserId).toList());
        return PageResponse.from(p, m -> member(m, refs.get(m.getUserId())));
    }

    @Transactional(readOnly = true)
    public List<InvitationView> pendingInvitations(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_VIEW);
        Instant now = clock.instant();
        return invitations.findByOrgIdAndStatusOrderByCreatedAtDesc(ctx.orgId(), InvitationStatus.PENDING, PageRequest.of(0, 200)).stream()
                .filter(i -> i.isPending(now)).map(i -> invitation(i, ctx.org().getName())).toList();
    }

    @Transactional
    public InviteResult invite(AuthenticatedUser me, UUID orgId, InviteMember req) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        requireOwnerFor(ctx, null, req.role());
        return doInvite(me, ctx.org(), req.phoneNumber(), req.role());
    }

    /** Used by the Admin Console when creating an organization or assigning its administrator. */
    @Transactional
    public InviteResult inviteAsPlatform(AuthenticatedUser me, Organization org, String phone, OrgRole role) {
        access.requirePlatform(me);
        return doInvite(me, org, phone, role);
    }

    private InviteResult doInvite(AuthenticatedUser me, Organization org, String rawPhone, OrgRole role) {
        PhoneNumbers.Normalized n;
        try {
            n = phones.normalize(rawPhone);
        } catch (RuntimeException e) {
            throw ApiException.badRequest("Enter a valid phone number with country code, e.g. +91 98765 43210.");
        }
        String hash = phones.hash(n.e164());
        Instant now = clock.instant();
        Optional<User> existing = users.findByPhoneHash(hash);
        if (existing.isPresent()) {
            Optional<OrgMember> m = members.findByOrgIdAndUserId(org.getId(), existing.get().getId());
            if (m.isPresent() && m.get().isActive()) throw ApiException.conflict("This person is already a member.");
        }
        for (OrgInvitation i : invitations.findByPhoneHashAndStatus(hash, InvitationStatus.PENDING))
            if (i.getOrgId().equals(org.getId())) i.revoke(); // a newer invitation replaces the old one
        OrgInvitation inv = invitations.save(new OrgInvitation(org.getId(), hash, UserDirectory.hint(n.e164()).substring(4), role, me.userId(), now, now.plus(INVITE_TTL)));
        audit.recordOrg(org.getId(), me.userId(), me.deviceId(), "ORG_MEMBER_INVITED", "invitation", inv.getId().toString(), "SUCCESS", role.name());
        return new InviteResult(invitation(inv, org.getName()), null);
    }

    @Transactional(readOnly = true)
    public List<InvitationView> myInvitations(AuthenticatedUser me) {
        User u = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        Instant now = clock.instant();
        List<OrgInvitation> list = invitations.findByPhoneHashAndStatus(u.getPhoneHash(), InvitationStatus.PENDING).stream().filter(i -> i.isPending(now)).toList();
        Map<UUID, String> names = new HashMap<>();
        orgs.findByIdIn(list.stream().map(OrgInvitation::getOrgId).toList()).forEach(o -> names.put(o.getId(), o.getName()));
        return list.stream().map(i -> invitation(i, names.get(i.getOrgId()))).toList();
    }

    /** Only the person whose phone number was invited can accept (matched on the identity phone hash). */
    @Transactional
    public MembershipView accept(AuthenticatedUser me, UUID invitationId) {
        User u = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        OrgInvitation inv = invitations.findById(invitationId).orElseThrow(() -> ApiException.notFound("Invitation"));
        Instant now = clock.instant();
        if (!inv.getPhoneHash().equals(u.getPhoneHash())) {
            audit.recordOrg(inv.getOrgId(), me.userId(), me.deviceId(), "ORG_INVITATION_ACCEPT", "invitation", invitationId.toString(), "DENIED", "phone mismatch");
            throw ApiException.notFound("Invitation");
        }
        if (!inv.isPending(now)) throw ApiException.invalidState("This invitation is no longer valid.");
        Organization org = orgs.findById(inv.getOrgId()).orElseThrow(() -> ApiException.notFound("Organization"));
        if (org.getStatus() == OrgStatus.ARCHIVED) throw ApiException.invalidState("This organization is archived.");
        OrgMember m = members.findByOrgIdAndUserId(org.getId(), me.userId()).orElse(null);
        if (m == null) m = new OrgMember(org.getId(), me.userId(), inv.getRole(), inv.getInvitedBy(), now);
        else m.reactivate(inv.getRole(), inv.getInvitedBy(), now);
        members.save(m);
        inv.accept(now);
        invitations.save(inv);
        audit.recordOrg(org.getId(), me.userId(), me.deviceId(), "ORG_MEMBER_JOINED", "user", me.userId().toString(), "SUCCESS", inv.getRole().name());
        return membership(org, m.getRole(), access.platformRole(me.userId()).orElse(null));
    }

    @Transactional
    public void revokeInvitation(AuthenticatedUser me, UUID orgId, UUID invitationId) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        OrgInvitation inv = invitations.findByIdAndOrgId(invitationId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Invitation"));
        inv.revoke();
        invitations.save(inv);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "ORG_INVITATION_REVOKED", "invitation", invitationId.toString(), "SUCCESS", null);
    }

    @Transactional
    public MemberView changeRole(AuthenticatedUser me, UUID orgId, UUID userId, OrgRole role) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        OrgMember m = members.findByOrgIdAndUserId(ctx.orgId(), userId).filter(OrgMember::isActive).orElseThrow(() -> ApiException.notFound("Member"));
        requireOwnerFor(ctx, m.getRole(), role);
        if (isAdministrator(m.getRole()) && !isAdministrator(role)) requireAnotherAdmin(ctx.orgId());
        OrgRole before = m.getRole();
        m.setRole(role, clock.instant());
        members.save(m);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "ORG_MEMBER_ROLE_CHANGED", "user", userId.toString(), "SUCCESS", before + "->" + role);
        return member(m, directory.ref(userId));
    }

    @Transactional
    public void revoke(AuthenticatedUser me, UUID orgId, UUID userId) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        OrgMember m = members.findByOrgIdAndUserId(ctx.orgId(), userId).filter(OrgMember::isActive).orElseThrow(() -> ApiException.notFound("Member"));
        requireOwnerFor(ctx, m.getRole(), null);
        if (isAdministrator(m.getRole())) requireAnotherAdmin(ctx.orgId());
        m.revoke(clock.instant());
        members.save(m);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "ORG_MEMBER_REVOKED", "user", userId.toString(), "SUCCESS", null);
    }

    /** Owners and administrators both administer the organization; at least one must remain. */
    static boolean isAdministrator(OrgRole role) { return role == OrgRole.ORG_OWNER || role == OrgRole.ORG_ADMIN; }

    /** Only an owner (or a platform super admin) may grant, change or remove the owner role. */
    private static void requireOwnerFor(OrgContext ctx, OrgRole current, OrgRole next) {
        boolean touchesOwner = current == OrgRole.ORG_OWNER || next == OrgRole.ORG_OWNER;
        if (touchesOwner && ctx.role() != OrgRole.ORG_OWNER && ctx.platformRole() != PlatformRole.SUPER_ADMIN)
            throw new ApiException(com.exiwave.common.error.ErrorCode.FORBIDDEN, "Only an organization owner can grant or remove the owner role.");
    }

    private void requireAnotherAdmin(UUID orgId) {
        if (members.countByOrgIdAndStatusAndRole(orgId, MemberStatus.ACTIVE, OrgRole.ORG_ADMIN)
                + members.countByOrgIdAndStatusAndRole(orgId, MemberStatus.ACTIVE, OrgRole.ORG_OWNER) <= 1)
            throw new ApiException(com.exiwave.common.error.ErrorCode.BUSINESS_RULE_VIOLATION, "An organization must keep at least one administrator.");
    }

    static MemberView member(OrgMember m, UserRef ref) {
        return new MemberView(m.getUserId(), ref == null ? "Unknown user" : ref.displayName(), ref == null ? null : ref.phoneHint(), m.getRole(), m.getStatus(),
                m.getCreatedAt(), m.getAddedBy());
    }

    static InvitationView invitation(OrgInvitation i, String orgName) {
        return new InvitationView(i.getId(), i.getOrgId(), orgName, "••••" + i.getPhoneHint(), i.getRole(), i.getStatus(), i.getCreatedAt(), i.getExpiresAt());
    }
}
