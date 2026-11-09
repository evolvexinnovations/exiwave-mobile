package com.exiwave.connect.access;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.domain.ConnectEnums.OrgStatus;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.OrgMember;
import com.exiwave.connect.domain.Organization;
import com.exiwave.connect.domain.PlatformAdmin;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.EnumSet;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * The single tenant-isolation and RBAC gate for ExiWave Connect. Rules:
 * <ul>
 *   <li>An organization is visible only to its ACTIVE members and to platform administrators. Everyone
 *       else gets 404 (no existence oracle) and the attempt is audited as {@code CONNECT_ACCESS_DENIED}.</li>
 *   <li>Members get the permissions of their role; PLATFORM_ADMIN gets read access everywhere;
 *       SUPER_ADMIN gets everything.</li>
 *   <li>SUSPENDED organizations are read-only for their members; ARCHIVED ones are hidden from members.</li>
 * </ul>
 * Services must obtain an {@link OrgContext} from here and then load data with {@code findByIdAndOrgId}.
 */
@Service
public class ConnectAccess {
    private static final Set<Permission> READ_ONLY = EnumSet.of(Permission.ORG_VIEW, Permission.MEMBERS_VIEW, Permission.WORKFLOW_VIEW,
            Permission.EXECUTION_VIEW, Permission.CONNECTOR_VIEW, Permission.SERVICE_VIEW, Permission.TASK_VIEW, Permission.AUDIT_VIEW);

    private final ConnectRepositories.Organizations orgs;
    private final ConnectRepositories.Members members;
    private final ConnectRepositories.PlatformAdmins admins;
    private final AuditService audit;

    public ConnectAccess(ConnectRepositories.Organizations orgs, ConnectRepositories.Members members,
                         ConnectRepositories.PlatformAdmins admins, AuditService audit) {
        this.orgs = orgs;
        this.members = members;
        this.admins = admins;
        this.audit = audit;
    }

    @Transactional(readOnly = true, noRollbackFor = com.exiwave.common.error.ApiException.class)   // a refusal must not doom the caller's transaction
    public Optional<PlatformRole> platformRole(UUID userId) {
        return admins.findById(userId).map(PlatformAdmin::getRole);
    }

    /** Resolves the caller's effective permissions in {@code orgId} and requires {@code needed}. */
    @Transactional(readOnly = true, noRollbackFor = com.exiwave.common.error.ApiException.class)   // a refusal must not doom the caller's transaction
    public OrgContext require(AuthenticatedUser me, UUID orgId, Permission needed) {
        Organization org = orgs.findById(orgId).orElse(null);
        PlatformRole platform = platformRole(me.userId()).orElse(null);
        OrgMember m = org == null ? null : members.findByOrgIdAndUserId(orgId, me.userId()).filter(OrgMember::isActive).orElse(null);
        if (org == null || (m == null && platform == null) || (m != null && platform == null && org.getStatus() == OrgStatus.ARCHIVED)) {
            audit.recordOrg(org == null ? null : orgId, me.userId(), me.deviceId(), "CONNECT_ACCESS_DENIED", "organization",
                    String.valueOf(orgId), "DENIED", "not a member: " + needed);
            throw ApiException.notFound("Organization");
        }
        Set<Permission> perms = EnumSet.noneOf(Permission.class);
        if (m != null) perms.addAll(Permission.of(m.getRole()));
        if (platform == PlatformRole.SUPER_ADMIN) perms.addAll(Permission.superAdmin());
        else if (platform == PlatformRole.PLATFORM_ADMIN) perms.addAll(Permission.platformAdmin());
        if (org.getStatus() != OrgStatus.ACTIVE && platform != PlatformRole.SUPER_ADMIN) perms.retainAll(READ_ONLY);
        if (!perms.contains(needed)) {
            audit.recordOrg(orgId, me.userId(), me.deviceId(), "CONNECT_ACCESS_DENIED", "organization", orgId.toString(), "DENIED",
                    "missing permission " + needed);
            if (org.getStatus() != OrgStatus.ACTIVE) throw ApiException.invalidState("This organization is " + org.getStatus().name().toLowerCase() + ".");
            throw new ApiException(ErrorCode.PERMISSION_DENIED, "Your role does not allow this action.");
        }
        return new OrgContext(org, me, m == null ? null : m.getRole(), platform, Set.copyOf(perms));
    }

    /** Admin Console gate: any platform role. */
    @Transactional(readOnly = true, noRollbackFor = com.exiwave.common.error.ApiException.class)   // a refusal must not doom the caller's transaction
    public PlatformRole requirePlatform(AuthenticatedUser me) {
        return platformRole(me.userId()).orElseGet(() -> {
            audit.record(me.userId(), me.deviceId(), "ADMIN_ACCESS_DENIED", "platform", "console", "DENIED", "no platform role");
            throw new ApiException(ErrorCode.PERMISSION_DENIED, "Platform administrator access is required.");
        });
    }

    /** Destructive / privilege-changing platform operations. */
    @Transactional(readOnly = true, noRollbackFor = com.exiwave.common.error.ApiException.class)   // a refusal must not doom the caller's transaction
    public void requireSuperAdmin(AuthenticatedUser me) {
        if (platformRole(me.userId()).orElse(null) != PlatformRole.SUPER_ADMIN) {
            audit.record(me.userId(), me.deviceId(), "ADMIN_ACCESS_DENIED", "platform", "super-admin", "DENIED", "not super admin");
            throw new ApiException(ErrorCode.PERMISSION_DENIED, "Super administrator access is required.");
        }
    }
}
