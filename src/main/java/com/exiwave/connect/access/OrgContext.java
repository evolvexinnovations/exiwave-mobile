package com.exiwave.connect.access;

import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.domain.ConnectEnums.OrgRole;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.Organization;

import java.util.Set;
import java.util.UUID;

/** Result of an authorization check: the organization, who is acting and with which effective permissions. */
public record OrgContext(Organization org, AuthenticatedUser actor, OrgRole role, PlatformRole platformRole, Set<Permission> permissions) {
    public UUID orgId() { return org.getId(); }
    public UUID userId() { return actor.userId(); }
    public boolean can(Permission p) { return permissions.contains(p); }
}
