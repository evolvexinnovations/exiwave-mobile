package com.exiwave.circles.verification;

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

public final class VerificationRepositories {
    private VerificationRepositories() {}

    public interface Roles extends JpaRepository<PlatformRole, PlatformRole.Key> {
        List<PlatformRole> findByUserId(UUID userId);
        List<PlatformRole> findByRoleIn(Collection<String> roles);
    }

    public interface Requests extends JpaRepository<VerificationRequest, UUID> {
        Optional<VerificationRequest> findFirstByCircleIdAndStatusIn(UUID circleId, Collection<String> statuses);
        Optional<VerificationRequest> findFirstByCircleIdOrderByCreatedAtDesc(UUID circleId);
        long countByCircleIdAndCreatedAtAfter(UUID circleId, Instant after);
        long countByStatus(String status);

        /** Reviewer queue: optional status / sector / submitted-date filters and a search over organization name. */
        @Query("""
                select r from VerificationRequest r
                where (:status is null or r.status = :status)
                  and (:sector is null or r.sector = :sector)
                  and r.status <> 'DRAFT'
                  and (cast(:from as timestamp) is null or r.submittedAt >= :from)
                  and (cast(:to as timestamp) is null or r.submittedAt < :to)
                  and (:q is null or lower(r.orgName) like lower(concat('%', cast(:q as string), '%')))
                order by r.submittedAt asc nulls last
                """)
        Page<VerificationRequest> queue(@Param("status") String status, @Param("sector") String sector, @Param("from") Instant from,
                                        @Param("to") Instant to, @Param("q") String q, Pageable pageable);
    }

    public interface Evidence extends JpaRepository<VerificationEvidence, UUID> {
        @Query("select new com.exiwave.circles.verification.VerificationRepositories$EvidenceMeta(e.id, e.fileName, e.contentType, e.sizeBytes, e.createdAt) from VerificationEvidence e where e.requestId = :requestId order by e.createdAt")
        List<EvidenceMeta> metaFor(@Param("requestId") UUID requestId);
        long countByRequestId(UUID requestId);
        Optional<VerificationEvidence> findByIdAndRequestId(UUID id, UUID requestId);
    }

    public record EvidenceMeta(UUID id, String fileName, String contentType, int sizeBytes, Instant createdAt) {}

    public interface Events extends JpaRepository<VerificationEvent, UUID> {
        List<VerificationEvent> findByCircleIdOrderByCreatedAtDesc(UUID circleId);
    }
}
