package com.exiwave.connect.ops;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.connect.domain.ApiCredential;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Workflow;
import com.exiwave.connect.domain.WorkflowExecution;
import com.exiwave.connect.engine.ExecutionService;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.support.Json;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Unauthenticated-by-JWT entry points: API trigger (organization API key) and webhooks (HMAC signature).
 * A key or webhook can only start workflows of its own organization; failures are audited.
 */
@Service
public class PublicTriggerService {
    public record Accepted(UUID executionId, String status, boolean duplicate) {}

    private final ApiCredentialService credentials;
    private final ConnectRepositories.Workflows workflows;
    private final ExecutionService executions;
    private final SecretCipher cipher;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ConnectRepositories.Executions executionRepo;
    private final java.time.Clock clock;

    public PublicTriggerService(ApiCredentialService credentials, ConnectRepositories.Workflows workflows, ExecutionService executions,
                                SecretCipher cipher, RateLimiter rateLimiter, AuditService audit, ConnectRepositories.Executions executionRepo, java.time.Clock clock) {
        this.executionRepo = executionRepo;
        this.clock = clock;
        this.credentials = credentials;
        this.workflows = workflows;
        this.executions = executions;
        this.cipher = cipher;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
    }

    @Transactional(noRollbackFor = ApiException.class)
    public Accepted apiRun(String apiKey, UUID workflowId, String rawBody, String idempotencyKey) {
        ApiCredential key = credentials.authenticate(apiKey);
        Workflow w = workflows.findByIdAndOrgId(workflowId, key.getOrgId()).orElse(null);
        if (w == null) {
            audit.recordOrg(key.getOrgId(), null, null, "API_TRIGGER_DENIED", "workflow", workflowId.toString(), "DENIED", "workflow not in key's organization");
            throw ApiException.notFound("Workflow");
        }
        if (!"TRIGGER_API".equals(w.getTriggerType())) throw ApiException.invalidState("This workflow is not started by API requests.");
        return start(w, rawBody, idempotencyKey, "TRIGGER_API");
    }

    /** Max clock difference between the sender's timestamp and ours (replay window). */
    public static final long WEBHOOK_TOLERANCE_SECONDS = 300;

    /**
     * Signed webhook. The sender signs {@code <timestamp>.<raw body>} with the workflow's secret:
     * {@code X-ExiWave-Signature: sha256=hex(HMAC-SHA256(secret, timestamp + "." + body))}, {@code X-ExiWave-Timestamp: <unix seconds>}.
     * Requests older (or newer) than 5 minutes are refused, and every event carries an id ({@code Idempotency-Key}
     * or {@code X-ExiWave-Event-Id}): a repeated id never starts a second run — together this stops replays.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public Accepted webhook(String token, String signature, String timestamp, String eventId, String rawBody) {
        if (token == null || !token.matches("[A-Za-z0-9]{8,64}")) throw ApiException.notFound("Webhook");
        rateLimiter.check("connect:webhook:" + token, 120, Duration.ofMinutes(1));
        Workflow w = workflows.findByWebhookToken(token).orElseThrow(() -> ApiException.notFound("Webhook"));
        if (!"TRIGGER_WEBHOOK".equals(w.getTriggerType()) || w.getWebhookSecretCt() == null) throw ApiException.notFound("Webhook");
        long ts;
        try { ts = Long.parseLong(timestamp == null ? "" : timestamp.trim()); } catch (NumberFormatException e) { ts = Long.MIN_VALUE; }
        long now = clock.instant().getEpochSecond();
        if (ts == Long.MIN_VALUE || Math.abs(now - ts) > WEBHOOK_TOLERANCE_SECONDS) {
            audit.recordOrg(w.getOrgId(), null, null, "WEBHOOK_TIMESTAMP_REJECTED", "workflow", w.getId().toString(), "DENIED", timestamp == null ? "missing" : "skew");
            throw new ApiException(ErrorCode.UNAUTHENTICATED, "Missing or stale X-ExiWave-Timestamp (must be within " + WEBHOOK_TOLERANCE_SECONDS / 60 + " minutes).");
        }
        String expected = "sha256=" + Hashing.hmacSha256Hex(cipher.decrypt(w.getWebhookSecretCt()), ts + "." + (rawBody == null ? "" : rawBody));
        if (signature == null || !Hashing.constantTimeEquals(expected, signature.trim().toLowerCase())) {
            audit.recordOrg(w.getOrgId(), null, null, "WEBHOOK_SIGNATURE_INVALID", "workflow", w.getId().toString(), "DENIED", null);
            throw new ApiException(ErrorCode.UNAUTHENTICATED, "Invalid webhook signature.");
        }
        if (eventId == null || !eventId.trim().matches("[A-Za-z0-9._:-]{1,100}"))
            throw ApiException.badRequest("Every webhook event needs an id: send Idempotency-Key (or X-ExiWave-Event-Id), up to 100 letters, digits, . _ : -");
        return start(w, rawBody, eventId.trim(), "TRIGGER_WEBHOOK");
    }

    private Accepted start(Workflow w, String rawBody, String idempotencyKey, String trigger) {
        Map<String, Object> input = parse(rawBody);
        boolean duplicate = idempotencyKey != null && !idempotencyKey.isBlank()
                && executionRepo.findByWorkflowIdAndIdempotencyKey(w.getId(), idempotencyKey.trim()).isPresent();
        WorkflowExecution e = executions.startInternal(w, trigger, input, idempotencyKey, null);
        return new Accepted(e.getId(), e.getStatus().name(), duplicate);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> parse(String raw) {
        if (raw == null || raw.isBlank()) return new LinkedHashMap<>();
        if (raw.length() > 64_000) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The request body is too large (max 64 KB).");
        Object o = Json.any(raw);
        if (!(o instanceof Map<?, ?> m)) throw ApiException.badRequest("The request body must be a JSON object.");
        return (Map<String, Object>) m;
    }
}
