package com.exiwave.connect.trust;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class TrustRepositories {
    private TrustRepositories() {}

    public record EvidenceMeta(UUID id, String fileName, String contentType, int sizeBytes, String sha256, Instant createdAt) {}

    public interface Requests extends JpaRepository<BusinessVerificationRequest, UUID> {
        Optional<BusinessVerificationRequest> findFirstByBusinessAccountIdOrderByCreatedAtDesc(UUID businessAccountId);
        Optional<BusinessVerificationRequest> findFirstByBusinessAccountIdAndStatusIn(UUID businessAccountId, Collection<String> statuses);
        Optional<BusinessVerificationRequest> findFirstByBusinessAccountIdAndStatusOrderByDecidedAtDesc(UUID businessAccountId, String status);
        long countByBusinessAccountIdAndCreatedAtAfter(UUID businessAccountId, Instant after);
        long countByStatus(String status);
        @Query("select r from BusinessVerificationRequest r where r.status in ('PENDING','NEEDS_INFO') order by r.riskScore desc, r.submittedAt asc")
        Page<BusinessVerificationRequest> queueOpen(Pageable page);
        @Query("select r from BusinessVerificationRequest r where r.status = :status order by coalesce(r.decidedAt, r.submittedAt, r.createdAt) desc")
        Page<BusinessVerificationRequest> queueByStatus(@Param("status") String status, Pageable page);
        /** Other businesses' requests with the same registration number (fraud check). */
        @Query("select count(r) from BusinessVerificationRequest r where upper(r.registrationNumber) = upper(:number) and r.businessAccountId <> :businessId and r.orgId <> :orgId and r.status in ('PENDING','NEEDS_INFO','APPROVED')")
        long sameRegistrationElsewhere(@Param("number") String number, @Param("businessId") UUID businessId, @Param("orgId") UUID orgId);
    }

    public interface Evidence extends JpaRepository<TrustRecords.Evidence, UUID> {
        @Query("select new com.exiwave.connect.trust.TrustRepositories$EvidenceMeta(e.id, e.fileName, e.contentType, e.sizeBytes, e.sha256, e.createdAt) from BusinessEvidence e where e.requestId = :requestId order by e.createdAt")
        List<EvidenceMeta> metaFor(@Param("requestId") UUID requestId);
        long countByRequestId(UUID requestId);
        Optional<TrustRecords.Evidence> findByIdAndRequestId(UUID id, UUID requestId);
        /** The same file attached to another business's request (fraud check: reused / borrowed documents). */
        @Query("select count(e) from BusinessEvidence e, BusinessVerificationRequest r where e.requestId = r.id and e.sha256 = :sha and r.businessAccountId <> :businessId and r.orgId <> :orgId")
        long sameFileElsewhere(@Param("sha") String sha, @Param("businessId") UUID businessId, @Param("orgId") UUID orgId);
    }

    public interface EmailChecks extends JpaRepository<TrustRecords.EmailCheck, UUID> {
        Optional<TrustRecords.EmailCheck> findFirstByBusinessAccountIdAndVerifiedAtIsNullOrderByCreatedAtDesc(UUID businessAccountId);
        Optional<TrustRecords.EmailCheck> findFirstByBusinessAccountIdAndEmailHashAndVerifiedAtAfterOrderByVerifiedAtDesc(UUID businessAccountId, String emailHash, Instant after);
        Optional<TrustRecords.EmailCheck> findFirstByBusinessAccountIdAndVerifiedAtAfterOrderByVerifiedAtDesc(UUID businessAccountId, Instant after);
        long countByUserIdAndCreatedAtAfter(UUID userId, Instant after);
        /** Businesses of other organizations that proved a mailbox on this domain (fraud check). */
        @Query("select count(distinct c.businessAccountId) from BusinessEmailCheck c, BusinessAccount b where c.businessAccountId = b.id and c.emailDomain = :domain and c.verifiedAt is not null and b.orgId <> :orgId")
        long domainUsedByOtherOrgs(@Param("domain") String domain, @Param("orgId") UUID orgId);
    }

    public interface Events extends JpaRepository<TrustRecords.Event, UUID> {
        List<TrustRecords.Event> findByBusinessAccountIdOrderByCreatedAtDesc(UUID businessAccountId);
    }

    public interface Payments extends JpaRepository<TrustRecords.Payment, UUID> {
        Optional<TrustRecords.Payment> findByProviderOrderId(String orderId);
        List<TrustRecords.Payment> findByBusinessAccountIdOrderByCreatedAtDesc(UUID businessAccountId);
        List<TrustRecords.Payment> findByWorkflowIdOrderByCreatedAtDesc(UUID workflowId);
        /** 23 Dec: one free trial per organization. */
        boolean existsByOrgIdAndProvider(UUID orgId, String provider);
        long countByBusinessAccountIdAndStatusAndCreatedAtAfter(UUID businessAccountId, String status, Instant after);
    }

    public interface Reports extends JpaRepository<TrustRecords.Report, UUID> {
        boolean existsByBusinessAccountIdAndReporterIdAndStatus(UUID businessAccountId, UUID reporterId, String status);
        long countByBusinessAccountIdAndStatusAndCreatedAtAfter(UUID businessAccountId, String status, Instant after);
        List<TrustRecords.Report> findByBusinessAccountIdAndStatusOrderByCreatedAtDesc(UUID businessAccountId, String status);
        long countByReporterIdAndCreatedAtAfter(UUID reporterId, Instant after);
    }
}
