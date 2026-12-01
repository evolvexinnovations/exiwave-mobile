package com.exiwave.connect.domain;

/** Closed vocabularies for ExiWave Connect. Stored as strings; changing a name is a migration. */
public final class ConnectEnums {
    private ConnectEnums() {}

    public enum PlatformRole { SUPER_ADMIN, PLATFORM_ADMIN }
    public enum OrgCategory { GOVERNMENT, MUNICIPAL, PUBLIC_SERVICES, INSTITUTION, ENTERPRISE, BUSINESS, OTHER }
    /** What the organization does; drives templates and defaults only, never engine behaviour. */
    public enum Industry { RETAIL, RECRUITMENT, EDUCATION, CORPORATE, REAL_ESTATE, AUTOMOTIVE, LOGISTICS, HEALTHCARE, BANKING, GOVERNMENT, OTHER }
    public enum BusinessStatus { ACTIVE, PAUSED, SUSPENDED }
    /** ACTIVE: the bot waits for the customer. HANDOFF: a person handles it. The rest are closed. */
    public enum ConversationStatus {
        ACTIVE, HANDOFF, ENDED, FAILED, EXPIRED, CLOSED;
        public boolean open() { return this == ACTIVE || this == HANDOFF; }
    }
    public enum CatalogItemType { PRODUCT, SERVICE, SUPPORT, APPOINTMENT, INFO, LINK, WORKFLOW }
    public enum CatalogStatus { DRAFT, PUBLISHED, HIDDEN }
    public enum Availability { AVAILABLE, LIMITED, OUT_OF_STOCK, UNAVAILABLE }
    public enum OrgStatus { ACTIVE, SUSPENDED, ARCHIVED }
    /** Ordered from most to least privileged. */
    public enum OrgRole { ORG_OWNER, ORG_ADMIN, BUILDER, PUBLISHER, INTEGRATION_ADMIN, OPERATOR, SUPPORT_AGENT, AUDITOR, VIEWER }
    public enum MemberStatus { ACTIVE, REVOKED }
    public enum InvitationStatus { PENDING, ACCEPTED, REVOKED, EXPIRED }

    public enum ConnectorType { HTTP_API, SMTP_EMAIL, SMS_GATEWAY, SANDBOX }
    public enum ConnectorMode { LIVE, SANDBOX }
    public enum ConnectorAuth { NONE, API_KEY_HEADER, BEARER, BASIC }
    /** UNVERIFIED until a health check succeeds — a connector is never reported CONNECTED without evidence. */
    public enum ConnectorStatus { UNVERIFIED, CONNECTED, FAILING, DISABLED }

    public enum WorkflowStatus { DRAFT, PENDING_APPROVAL, PUBLISHED, DISABLED, ARCHIVED }
    public enum ExecutionStatus {
        QUEUED, RUNNING, SUCCEEDED, FAILED, CANCELLED, TIMED_OUT,
        /** A business chat waiting for the customer's next message (conversation workflows only). */
        WAITING_INPUT,
        /** Paused at an Approval step: no worker or transaction is held; a decision or the deadline queues it again. */
        WAITING_APPROVAL;
        public boolean terminal() { return this != QUEUED && this != RUNNING && this != WAITING_INPUT && this != WAITING_APPROVAL; }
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
