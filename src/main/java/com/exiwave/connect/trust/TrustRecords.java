package com.exiwave.connect.trust;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Small entities of the business-trust module. */
public final class TrustRecords {
    private TrustRecords() {}

    @Entity(name = "BusinessEvidence")
    @Table(name = "business_verification_evidence")
    public static class Evidence {
        @Id private UUID id;
        @Column(name = "request_id", nullable = false) private UUID requestId;
        @Column(name = "file_name", nullable = false) private String fileName;
        @Column(name = "content_type", nullable = false) private String contentType;
        @Column(name = "size_bytes", nullable = false) private int sizeBytes;
        @Column(nullable = false) private String sha256;
        @Basic(fetch = FetchType.LAZY) @Column(nullable = false) private byte[] data;
        @Column(name = "uploaded_by", nullable = false) private UUID uploadedBy;
        @Column(name = "created_at", nullable = false) private Instant createdAt;

        protected Evidence() {}
        Evidence(UUID requestId, String fileName, String contentType, byte[] data, String sha256, UUID by, Instant now) {
            this.id = UUID.randomUUID(); this.requestId = requestId; this.fileName = fileName; this.contentType = contentType;
            this.sizeBytes = data.length; this.sha256 = sha256; this.data = data; this.uploadedBy = by; this.createdAt = now;
        }
        public UUID getId() { return id; }
        public UUID getRequestId() { return requestId; }
        public String getFileName() { return fileName; }
        public String getContentType() { return contentType; }
        public int getSizeBytes() { return sizeBytes; }
        public String getSha256() { return sha256; }
        public byte[] getData() { return data; }
        public Instant getCreatedAt() { return createdAt; }
    }

    /** Work-email proof for a business: only the domain and a keyed hash of the address are kept. */
    @Entity(name = "BusinessEmailCheck")
    @Table(name = "business_email_check")
    public static class EmailCheck {
        @Id private UUID id;
        @Column(name = "business_account_id", nullable = false) private UUID businessAccountId;
        @Column(name = "user_id", nullable = false) private UUID userId;
        @Column(name = "email_domain", nullable = false) private String emailDomain;
        @Column(name = "email_hash", nullable = false) private String emailHash;
        @Column(nullable = false) private String category;
        @Column(name = "code_hash", nullable = false) private String codeHash;
        @Column(nullable = false) private int attempts;
        @Column(name = "expires_at", nullable = false) private Instant expiresAt;
        @Column(name = "verified_at") private Instant verifiedAt;
        @Column(name = "created_at", nullable = false) private Instant createdAt;

        protected EmailCheck() {}
        EmailCheck(UUID businessAccountId, UUID userId, String domain, String emailHash, String category, String codeHash, Instant expiresAt, Instant now) {
            this.id = UUID.randomUUID(); this.businessAccountId = businessAccountId; this.userId = userId; this.emailDomain = domain;
            this.emailHash = emailHash; this.category = category; this.codeHash = codeHash; this.expiresAt = expiresAt; this.createdAt = now;
        }
        public UUID getId() { return id; }
        public UUID getBusinessAccountId() { return businessAccountId; }
        public UUID getUserId() { return userId; }
        public String getEmailDomain() { return emailDomain; }
        public String getEmailHash() { return emailHash; }
        public String getCategory() { return category; }
        public String getCodeHash() { return codeHash; }
        public int getAttempts() { return attempts; }
        public Instant getExpiresAt() { return expiresAt; }
        public Instant getVerifiedAt() { return verifiedAt; }
        void failedAttempt() { attempts++; }
        void verified(Instant now) { verifiedAt = now; }
    }

    @Entity(name = "BusinessVerificationEvent")
    @Table(name = "business_verification_event")
    public static class Event {
        @Id private UUID id;
        @Column(name = "business_account_id", nullable = false) private UUID businessAccountId;
        @Column(name = "request_id") private UUID requestId;
        @Column(name = "actor_id") private UUID actorId;
        @Column(nullable = false) private String action;
        @Column(name = "from_status") private String fromStatus;
        @Column(name = "to_status") private String toStatus;
        @Column private String reason;
        @Column(name = "created_at", nullable = false) private Instant createdAt;

        protected Event() {}
        Event(UUID businessAccountId, UUID requestId, UUID actorId, String action, String from, String to, String reason, Instant now) {
            this.id = UUID.randomUUID(); this.businessAccountId = businessAccountId; this.requestId = requestId; this.actorId = actorId;
            this.action = action; this.fromStatus = from; this.toStatus = to;
            this.reason = reason == null ? null : reason.length() > 500 ? reason.substring(0, 500) : reason; this.createdAt = now;
        }
        public String getAction() { return action; }
        public String getFromStatus() { return fromStatus; }
        public String getToStatus() { return toStatus; }
        public String getReason() { return reason; }
        public UUID getActorId() { return actorId; }
        public Instant getCreatedAt() { return createdAt; }
    }

    @Entity(name = "BusinessPlanPayment")
    @Table(name = "business_plan_payment")
    public static class Payment {
        @Id private UUID id;
        @Column(name = "org_id", nullable = false) private UUID orgId;
        @Column(name = "business_account_id") private UUID businessAccountId;
        /** TICK | WORKFLOW | WORKFLOW_UPGRADE */
        @Column(nullable = false) private String purpose = "TICK";
        @Column(name = "workflow_id") private UUID workflowId;
        @Column private String band;
        @Column(name = "plan_interval", nullable = false) private String planInterval;
        @Column(name = "amount_paise", nullable = false) private long amountPaise;
        @Column(nullable = false) private String currency;
        @Column(nullable = false) private String provider;
        @Column(name = "provider_order_id") private String providerOrderId;
        @Column(name = "provider_payment_id") private String providerPaymentId;
        @Column(nullable = false) private String status;
        @Column(name = "period_start") private Instant periodStart;
        @Column(name = "period_end") private Instant periodEnd;
        @Column(name = "created_by", nullable = false) private UUID createdBy;
        @Column private String note;
        @Column(name = "created_at", nullable = false) private Instant createdAt;
        @Column(name = "paid_at") private Instant paidAt;
        @Version private long version;

        protected Payment() {}
        Payment(UUID orgId, UUID businessAccountId, String interval, long amountPaise, String currency, String provider, String orderId, UUID by, String note, Instant now) {
            this.id = UUID.randomUUID(); this.orgId = orgId; this.businessAccountId = businessAccountId; this.planInterval = interval;
            this.amountPaise = amountPaise; this.currency = currency; this.provider = provider; this.providerOrderId = orderId;
            this.status = "CREATED"; this.createdBy = by; this.note = note; this.createdAt = now;
        }
        public UUID getId() { return id; }
        public UUID getOrgId() { return orgId; }
        public UUID getBusinessAccountId() { return businessAccountId; }
        public String getPurpose() { return purpose; }
        public UUID getWorkflowId() { return workflowId; }
        public String getBand() { return band; }
        Payment forWorkflow(String purpose, UUID workflowId, String band) { this.purpose = purpose; this.workflowId = workflowId; this.band = band; return this; }
        public String getPlanInterval() { return planInterval; }
        public long getAmountPaise() { return amountPaise; }
        public String getCurrency() { return currency; }
        public String getProvider() { return provider; }
        public String getProviderOrderId() { return providerOrderId; }
        public String getProviderPaymentId() { return providerPaymentId; }
        public String getStatus() { return status; }
        public Instant getPeriodStart() { return periodStart; }
        public Instant getPeriodEnd() { return periodEnd; }
        public String getNote() { return note; }
        public Instant getCreatedAt() { return createdAt; }
        public Instant getPaidAt() { return paidAt; }
        void paid(String paymentId, Instant start, Instant end, Instant now) { status = "PAID"; providerPaymentId = paymentId; periodStart = start; periodEnd = end; paidAt = now; }
        void failed() { status = "FAILED"; }
    }

    @Entity(name = "BusinessReport")
    @Table(name = "business_report")
    public static class Report {
        @Id private UUID id;
        @Column(name = "business_account_id", nullable = false) private UUID businessAccountId;
        @Column(name = "reporter_id", nullable = false) private UUID reporterId;
        @Column(nullable = false) private String reason;
        @Column private String note;
        @Column(nullable = false) private String status;
        @Column(name = "created_at", nullable = false) private Instant createdAt;

        protected Report() {}
        Report(UUID businessAccountId, UUID reporterId, String reason, String note, Instant now) {
            this.id = UUID.randomUUID(); this.businessAccountId = businessAccountId; this.reporterId = reporterId; this.reason = reason;
            this.note = note; this.status = "OPEN"; this.createdAt = now;
        }
        public UUID getId() { return id; }
        public UUID getBusinessAccountId() { return businessAccountId; }
        public UUID getReporterId() { return reporterId; }
        public String getReason() { return reason; }
        public String getNote() { return note; }
        public String getStatus() { return status; }
        public Instant getCreatedAt() { return createdAt; }
        void close(String s) { status = s; }
    }
}
