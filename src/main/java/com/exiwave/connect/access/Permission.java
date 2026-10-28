package com.exiwave.connect.access;

import com.exiwave.connect.domain.ConnectEnums.OrgRole;

import java.util.EnumSet;
import java.util.Set;

/**
 * Fine-grained permissions inside an organization. Roles map to permission sets here and only here;
 * every Connect service checks a permission, never a role name.
 */
public enum Permission {
    ORG_VIEW, ORG_MANAGE,
    MEMBERS_VIEW, MEMBERS_MANAGE,
    WORKFLOW_VIEW, WORKFLOW_EDIT, WORKFLOW_PUBLISH, WORKFLOW_RUN,
    EXECUTION_VIEW, EXECUTION_MANAGE,
    CONNECTOR_VIEW, CONNECTOR_MANAGE,
    SERVICE_VIEW, SERVICE_MANAGE,
    TASK_VIEW, TASK_MANAGE,
    APIKEY_MANAGE, AUDIT_VIEW;

    private static final Set<Permission> VIEWER = EnumSet.of(ORG_VIEW, MEMBERS_VIEW, WORKFLOW_VIEW, EXECUTION_VIEW, CONNECTOR_VIEW, SERVICE_VIEW, TASK_VIEW);
    private static final Set<Permission> OPERATOR = union(VIEWER, EnumSet.of(WORKFLOW_RUN, EXECUTION_MANAGE, TASK_MANAGE));
    private static final Set<Permission> BUILDER = union(OPERATOR, EnumSet.of(WORKFLOW_EDIT, SERVICE_MANAGE));
    private static final Set<Permission> ADMIN = EnumSet.allOf(Permission.class);
    /** What a PLATFORM_ADMIN may do inside any organization (read-only plus operational controls). */
    private static final Set<Permission> PLATFORM = union(VIEWER, EnumSet.of(AUDIT_VIEW));

    public static Set<Permission> of(OrgRole role) {
        return switch (role) {
            case ORG_ADMIN -> ADMIN;
            case BUILDER -> BUILDER;
            case OPERATOR -> OPERATOR;
            case VIEWER -> VIEWER;
        };
    }

    public static Set<Permission> platformAdmin() { return PLATFORM; }
    public static Set<Permission> superAdmin() { return ADMIN; }

    private static Set<Permission> union(Set<Permission> a, Set<Permission> b) {
        EnumSet<Permission> s = EnumSet.copyOf(a);
        s.addAll(b);
        return s;
    }
}
