package com.exiwave.common.audit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.UUID;

@Service
public class AuditService {
    private static final Logger log = LoggerFactory.getLogger(AuditService.class);
    private final AuditWriter writer;
    private final Clock clock;

    public AuditService(AuditWriter writer, Clock clock) {
        this.writer = writer;
        this.clock = clock;
    }

    /** Written outside the caller's transaction (see {@link AuditWriter}) so a rolled-back operation still leaves its trail. */
    public void record(UUID actorUserId, UUID actorDeviceId, String action, String targetType, String targetId,
                       String outcome, String metadata) {
        try {
            // Fit every value to its column (64/64/64/16/64/1024) and flush INSIDE the try: before, an
            // over-long target id ("groupId:userId" = 73 chars) failed at commit, after this catch, and
            // took the whole request down with a 409.
            writer.insert(new AuditEvent(actorUserId, actorDeviceId, cut(action, 64), cut(targetType, 64), cut(targetId, 64), cut(outcome, 16),
                    cut(MDC.get("requestId"), 64), metadata == null ? null : truncate(metadata), clock.instant()));
        } catch (RuntimeException e) {
            // Auditing must not take the request down, but its failure is itself notable.
            log.error("audit-write-failed action={} outcome={}", action, outcome, e);
        }
        log.info("audit action={} outcome={} actor={} target={}:{}", action, outcome, actorUserId, targetType, targetId);
    }

    /** Organization-scoped audit record (ExiWave Connect / Admin Console). */
    public void recordOrg(UUID orgId, UUID actorUserId, UUID actorDeviceId, String action, String targetType, String targetId,
                          String outcome, String metadata) {
        try {
            writer.insert(new AuditEvent(actorUserId, actorDeviceId, cut(action, 64), cut(targetType, 64), cut(targetId, 64), cut(outcome, 16),
                    cut(MDC.get("requestId"), 64), metadata == null ? null : truncate(metadata), clock.instant()).withOrg(orgId));
        } catch (RuntimeException e) {
            log.error("audit-write-failed action={} outcome={}", action, outcome, e);
        }
        log.info("audit action={} outcome={} actor={} org={} target={}:{}", action, outcome, actorUserId, orgId, targetType, targetId);
    }

    public void success(UUID actor, UUID device, String action, String targetType, String targetId) {
        record(actor, device, action, targetType, targetId, "SUCCESS", null);
    }

    public void denied(UUID actor, UUID device, String action, String targetType, String targetId, String reason) {
        record(actor, device, action, targetType, targetId, "DENIED", reason);
    }

    static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }

    private static String truncate(String s) {
        return s.length() <= 1000 ? s : s.substring(0, 1000);
    }
}
