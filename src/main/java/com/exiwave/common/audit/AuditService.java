package com.exiwave.common.audit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.UUID;

@Service
public class AuditService {
    private static final Logger log = LoggerFactory.getLogger(AuditService.class);
    private final AuditEventRepository repo;
    private final Clock clock;

    public AuditService(AuditEventRepository repo, Clock clock) {
        this.repo = repo;
        this.clock = clock;
    }

    /** Recorded in its own transaction so a rolled-back business operation still leaves its audit trail. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(UUID actorUserId, UUID actorDeviceId, String action, String targetType, String targetId,
                       String outcome, String metadata) {
        try {
            repo.save(new AuditEvent(actorUserId, actorDeviceId, action, targetType, targetId, outcome,
                    MDC.get("requestId"), metadata == null ? null : truncate(metadata), clock.instant()));
        } catch (RuntimeException e) {
            // Auditing must not take the request down, but its failure is itself notable.
            log.error("audit-write-failed action={} outcome={}", action, outcome, e);
        }
        log.info("audit action={} outcome={} actor={} target={}:{}", action, outcome, actorUserId, targetType, targetId);
    }

    public void success(UUID actor, UUID device, String action, String targetType, String targetId) {
        record(actor, device, action, targetType, targetId, "SUCCESS", null);
    }

    public void denied(UUID actor, UUID device, String action, String targetType, String targetId, String reason) {
        record(actor, device, action, targetType, targetId, "DENIED", reason);
    }

    private static String truncate(String s) {
        return s.length() <= 1000 ? s : s.substring(0, 1000);
    }
}
