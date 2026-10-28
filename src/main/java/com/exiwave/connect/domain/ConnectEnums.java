package com.exiwave.connect.domain;

/** Closed vocabularies for ExiWave Connect. Stored as strings; changing a name is a migration. */
public final class ConnectEnums {
    private ConnectEnums() {}

    public enum PlatformRole { SUPER_ADMIN, PLATFORM_ADMIN }
    public enum OrgCategory { GOVERNMENT, MUNICIPAL, PUBLIC_SERVICES, INSTITUTION, ENTERPRISE, OTHER }
    public enum OrgStatus { ACTIVE, SUSPENDED, ARCHIVED }
    /** Ordered from most to least privileged. */
    public enum OrgRole { ORG_ADMIN, BUILDER, OPERATOR, VIEWER }
    public enum MemberStatus { ACTIVE, REVOKED }
    public enum InvitationStatus { PENDING, ACCEPTED, REVOKED, EXPIRED }

    public enum ConnectorType { HTTP_API, SMTP_EMAIL, SMS_GATEWAY, SANDBOX }
    public enum ConnectorMode { LIVE, SANDBOX }
    public enum ConnectorAuth { NONE, API_KEY_HEADER, BEARER, BASIC }
    /** UNVERIFIED until a health check succeeds — a connector is never reported CONNECTED without evidence. */
    public enum ConnectorStatus { UNVERIFIED, CONNECTED, FAILING, DISABLED }

    public enum WorkflowStatus { DRAFT, PENDING_APPROVAL, PUBLISHED, DISABLED, ARCHIVED }
    public enum ExecutionStatus {
        QUEUED, RUNNING, SUCCEEDED, FAILED, CANCELLED, TIMED_OUT;
        public boolean terminal() { return this != QUEUED && this != RUNNING; }
    }
    public enum NodeRunStatus { SUCCEEDED, FAILED, SKIPPED }

    public enum ServiceCategory { CERTIFICATES, REGISTRATION, TRANSPORT, UTILITIES, HEALTHCARE, EDUCATION, MUNICIPAL, OTHER }
    public enum ServiceStatus { DRAFT, ACTIVE, INACTIVE }
    public enum RequestStatus { SUBMITTED, IN_REVIEW, APPROVED, REJECTED, COMPLETED, FAILED }

    public enum TaskKind { REVIEW, SUPPORT_TICKET }
    public enum TaskStatus { OPEN, RESOLVED }
    public enum NotificationChannel { EMAIL, SMS, IN_APP }
    public enum NotificationStatus { SENT, SIMULATED, FAILED }
    public enum CredentialStatus { ACTIVE, REVOKED }
}
