package com.exiwave.connect.trust;

import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class TrustDtos {
    private TrustDtos() {}

    // ---------------------------------------------------------------- owner side
    public record EmailStart(@NotBlank @Size(max = 160) String email, @Size(max = 24) String category) {}
    public record EmailConfirm(@NotBlank @Size(max = 12) String code) {}
    public record EmailSent(String sentTo, Instant expiresAt, String domain) {}

    public record CreateRequest(@NotBlank @Size(max = 24) String category, @NotBlank @Size(max = 160) String legalName,
                                @NotBlank @Size(max = 16) String registrationType, @Size(max = 40) String registrationNumber,
                                @NotBlank @Size(max = 160) String contactEmail, @Size(max = 200) String website, @Size(max = 300) String address,
                                @Size(max = 1000) String note, @AssertTrue(message = "Confirm the declaration.") boolean declaration) {}
    public record Respond(@NotBlank @Size(max = 1000) String message) {}

    public record FindingView(String code, String severity, String message) {
        static FindingView of(FraudChecks.Finding f) { return new FindingView(f.code(), f.severity().name(), f.message()); }
    }
    public record EvidenceView(UUID id, String fileName, String contentType, int sizeBytes, Instant uploadedAt) {}

    /** The applicant's own view (no reviewer notes, no reviewer identity, no risk details). */
    public record RequestView(UUID id, UUID businessAccountId, String status, String category, String legalName, String registrationType,
                              String registrationNumber, String contactEmail, String website, String address, String note,
                              String infoRequest, String applicantResponse, String decisionReason, Instant createdAt, Instant submittedAt,
                              Instant decidedAt, List<EvidenceView> documents, int documentsNeeded) {}

    public record TickView(String status, boolean active, String category, String categoryLabel, Instant expiresAt) {}
    /** The verification (tick) subscription. {@code inGrace}: ended, still working until {@code graceEndsAt}. */
    public record PlanView(boolean active, String interval, Instant expiresAt, boolean required, boolean inGrace, Instant graceEndsAt) {}
    public record PriceView(String interval, long amountPaise, String currency, String label) {}

    /** Everything the Business page shows for one business account. */
    public record TrustOverview(UUID businessAccountId, String handle, String displayName, TickView tick, PlanView plan,
                                RequestView latestRequest, boolean canRequest, String cannotRequestReason, String provenEmailDomain,
                                boolean canPublish, List<String> publishBlockers, List<PriceView> prices, boolean paymentsEnabled,
                                String razorpayKeyId, List<PaymentView> payments) {}

    // ---------------------------------------------------------------- payments
    public record CreateOrder(@NotBlank @Pattern(regexp = "MONTHLY|YEARLY") String interval) {}
    public record OrderView(UUID paymentId, String orderId, long amountPaise, String currency, String keyId, String businessName, String description) {}
    public record ConfirmPayment(@NotBlank @Size(max = 64) String orderId, @NotBlank @Size(max = 64) String paymentId, @NotBlank @Size(max = 128) String signature) {}
    public record PaymentView(UUID id, String interval, long amountPaise, String currency, String provider, String status,
                              Instant periodStart, Instant periodEnd, Instant createdAt, Instant paidAt, String note,
                              String purpose, UUID workflowId, String band) {}

    // ---------------------------------------------------------------- workflow months (pricing v2)
    /**
     * One workflow's price and paid month. {@code next}: PAY (never paid / ended past grace), UPGRADE (the version going live
     * needs a bigger band than the one paid this month), RENEW (ends within 7 days or in grace) or NONE.
     */
    public record WorkflowPlanView(UUID workflowId, String name, int steps, int heavySteps, int units, String band, String bandLabel,
                                   long monthlyPaise, String monthlyLabel, String paidBand, String paidBandLabel, Instant expiresAt,
                                   boolean live, boolean inGrace, Instant graceEndsAt, String next, long amountDuePaise,
                                   boolean canPay, String cannotPayReason, boolean required, boolean paymentsEnabled, String razorpayKeyId,
                                   List<PaymentView> payments, int trialDays) {}
    /** 23 Dec (workflow audit F8): how long verification reviews took lately (median of the last 90 days), or null with too few. */
    public record ReviewTimes(Double typicalHours, int reviews) {}
    public record WorkflowComplimentary(@Min(1) @Max(12) int months, @NotBlank @Size(max = 300) String reason) {}

    // ---------------------------------------------------------------- reviewer side
    public record QueueItem(UUID id, UUID businessAccountId, String handle, String displayName, String orgName, String category,
                            String status, int riskScore, int highFindings, Instant submittedAt, int documents) {}
    public record ReviewDetail(UUID id, UUID businessAccountId, String handle, String displayName, String about, UUID orgId, String orgName,
                               String orgWebsite, Instant orgCreatedAt, UUID applicantId, String applicantName, String status, String category,
                               String legalName, String registrationType, String registrationNumber, String contactEmail, boolean contactEmailProven,
                               String website, String address, String note, Instant declarationAt, String infoRequest, String applicantResponse,
                               String decisionReason, String reviewerNotes, Instant submittedAt, Instant decidedAt, int riskScore,
                               List<FindingView> findings, List<EvidenceView> documents, TickView tick, long openReports,
                               List<HistoryEntry> history) {}
    public record HistoryEntry(String action, String fromStatus, String toStatus, String reason, UUID actorId, Instant at) {}
    public record Approve(@NotBlank @Size(max = 500) String reason, @Size(max = 1000) String notes, @Min(30) @Max(730) Integer validDays,
                          boolean risksAcknowledged) {}
    public record Decision(@NotBlank @Size(max = 500) String reason, @Size(max = 1000) String notes) {}
    public record AskInfo(@NotBlank @Size(max = 1000) String message, @Size(max = 1000) String notes) {}
    public record TickAction(@NotBlank @Size(max = 500) String reason) {}
    public record Complimentary(@NotBlank @Pattern(regexp = "MONTHLY|YEARLY") String interval, @NotBlank @Size(max = 300) String reason) {}
    public record Summary(long pending, long needsInfo, long approved, long rejected, Map<String, Long> openByCategory) {}

    // ---------------------------------------------------------------- app users
    public record ReportBusiness(@NotBlank @Pattern(regexp = "SCAM|IMPERSONATION|SPAM|ABUSE|OTHER") String reason, @Size(max = 500) String note) {}
    public record ReportView(UUID id, String reason, String note, Instant createdAt) {}
}
