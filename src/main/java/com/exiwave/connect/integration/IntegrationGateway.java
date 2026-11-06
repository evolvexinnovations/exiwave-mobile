package com.exiwave.connect.integration;

import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Connector;
import com.exiwave.connect.domain.ConnectorCall;
import com.exiwave.connect.support.Json;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * Executes calls through a connector: applies its credentials (decrypted only here, in memory), enforces
 * the SSRF guard, simulates SANDBOX connectors, records diagnostics ({@link ConnectorCall}) and keeps the
 * connector's health status truthful (CONNECTED only after a successful real call or health check).
 */
@Component
public class IntegrationGateway {
    public record CallResult(String outcome, Integer status, Object body, long durationMs, String error, boolean simulated, boolean retryable) {
        public boolean ok() { return "SUCCESS".equals(outcome) || "SIMULATED".equals(outcome); }
    }

    private final OutboundHttp http;
    private final SecretCipher cipher;
    private final ConnectRepositories.Connectors connectors;
    private final ConnectRepositories.ConnectorCalls calls;
    private final Clock clock;

    public IntegrationGateway(OutboundHttp http, SecretCipher cipher, ConnectRepositories.Connectors connectors,
                              ConnectRepositories.ConnectorCalls calls, Clock clock) {
        this.http = http;
        this.cipher = cipher;
        this.connectors = connectors;
        this.calls = calls;
        this.clock = clock;
    }

    /** HTTP call relative to the connector base URL. {@code attempt} lets sandbox connectors simulate transient failures. */
    public CallResult http(Connector c, String method, String path, Map<String, String> headers, String body, UUID executionId, String nodeId,
                           String purpose, int attempt) {
        String safePath = path == null ? "" : path;
        if (c.getStatus() == ConnectorStatus.DISABLED) return record(c, method, safePath, executionId, nodeId, purpose,
                new CallResult("BLOCKED", null, null, 0, "The connector is disabled.", false, false));
        if (c.getType() == ConnectorType.SANDBOX || c.getMode() == ConnectorMode.SANDBOX) return record(c, method, safePath, executionId, nodeId, purpose, simulate(c, attempt, body));
        if (c.getBaseUrl() == null || c.getBaseUrl().isBlank()) return record(c, method, safePath, executionId, nodeId, purpose,
                new CallResult("BLOCKED", null, null, 0, "The connector has no base URL.", false, false));
        if (!safePath.isEmpty() && (safePath.contains("://") || safePath.startsWith("//") || safePath.contains("@") || safePath.contains("\\")))
            return record(c, method, safePath, executionId, nodeId, purpose, new CallResult("BLOCKED", null, null, 0, "The path must be relative to the connector URL.", false, false));
        String url = c.getBaseUrl().replaceAll("/+$", "") + (safePath.isEmpty() || safePath.startsWith("/") || safePath.startsWith("?") ? safePath : "/" + safePath);
        Map<String, String> h = new LinkedHashMap<>(headers == null ? Map.of() : headers);
        applyAuth(c, h);
        OutboundHttp.Result r = http.send(new OutboundHttp.Request(method, url, h, body));
        Object parsed = r.body() == null ? null : (r.body().length() > 0 ? Json.any(r.body()) : "");
        return record(c, method, safePath, executionId, nodeId, purpose,
                new CallResult(r.outcome(), r.status(), parsed, r.durationMs(), r.error(), false, r.retryable()));
    }

    /** Health check: HTTP GET of base URL + config.healthPath, or an SMTP handshake. Updates the connector status. */
    public CallResult healthCheck(Connector c) {
        CallResult r;
        if (c.getType() == ConnectorType.SMTP_EMAIL && c.getMode() == ConnectorMode.LIVE) {
            long start = System.nanoTime();
            try {
                JavaMailSenderImpl s = mailSender(c);
                s.testConnection();
                r = new CallResult("SUCCESS", null, null, (System.nanoTime() - start) / 1_000_000, null, false, false);
            } catch (Exception e) {
                r = new CallResult("NETWORK_ERROR", null, null, (System.nanoTime() - start) / 1_000_000,
                        "SMTP connection failed (" + e.getClass().getSimpleName() + ").", false, true);
            }
            record(c, "SMTP", "(handshake)", null, null, "HEALTH_CHECK", r);
        } else {
            String path = String.valueOf(Json.map(c.getConfig()).getOrDefault("healthPath", ""));
            r = http(c, "GET", path, Map.of(), null, null, null, "HEALTH_CHECK", 1);
            if ("HTTP_ERROR".equals(r.outcome()) && r.status() != null && r.status() < 500 && r.status() != 401 && r.status() != 403 && r.status() != 429) {
                // the system answered: reachable, credentials not rejected
                r = new CallResult("SUCCESS", r.status(), r.body(), r.durationMs(), null, false, false);
            }
        }
        updateStatus(c.getId(), r, true);
        return r;
    }

    /** Sends an email through an SMTP_EMAIL connector (LIVE) — callers handle SANDBOX before reaching here. */
    public CallResult sendEmail(Connector c, String to, String subject, String body, UUID executionId, String nodeId) {
        long start = System.nanoTime();
        try {
            JavaMailSenderImpl s = mailSender(c);
            var msg = s.createMimeMessage();
            MimeMessageHelper h = new MimeMessageHelper(msg, false, StandardCharsets.UTF_8.name());
            Map<String, Object> cfg = Json.map(c.getConfig());
            h.setFrom(String.valueOf(cfg.getOrDefault("fromAddress", cfg.getOrDefault("username", ""))));
            h.setTo(to);
            h.setSubject(subject);
            h.setText(body, false);
            s.send(msg);
            return record(c, "SMTP", "(send)", executionId, nodeId, "WORKFLOW", new CallResult("SUCCESS", null, null, (System.nanoTime() - start) / 1_000_000, null, false, false));
        } catch (Exception e) {
            return record(c, "SMTP", "(send)", executionId, nodeId, "WORKFLOW", new CallResult("NETWORK_ERROR", null, null, (System.nanoTime() - start) / 1_000_000,
                    "Email delivery failed (" + e.getClass().getSimpleName() + ").", false, true));
        }
    }

    JavaMailSenderImpl mailSender(Connector c) throws Exception {
        Map<String, Object> cfg = Json.map(c.getConfig());
        String host = String.valueOf(cfg.getOrDefault("host", ""));
        int port = Integer.parseInt(String.valueOf(cfg.getOrDefault("port", "587")));
        // same SSRF rule as HTTP: the SMTP host must resolve to public addresses
        http.validate("https://" + host + (port == 465 || port == 587 || port == 25 ? "" : ":" + port));
        for (InetAddress a : InetAddress.getAllByName(host)) if (!allowPrivate() && OutboundHttp.isPrivate(a)) throw new IllegalStateException("private");
        JavaMailSenderImpl s = new JavaMailSenderImpl();
        s.setHost(host);
        s.setPort(port);
        s.setUsername(cfg.get("username") == null ? null : String.valueOf(cfg.get("username")));
        s.setPassword(c.getSecretCiphertext() == null ? null : cipher.decrypt(c.getSecretCiphertext()));
        Properties p = s.getJavaMailProperties();
        p.put("mail.smtp.auth", String.valueOf(s.getUsername() != null));
        p.put("mail.smtp.starttls.enable", "true");
        p.put("mail.smtp.connectiontimeout", "5000");
        p.put("mail.smtp.timeout", "10000");
        p.put("mail.smtp.writetimeout", "10000");
        return s;
    }

    private boolean allowPrivate() {
        try {
            return http.validate("http://127.0.0.1") != null;
        } catch (OutboundHttp.BlockedException e) {
            return false;
        }
    }

    private void applyAuth(Connector c, Map<String, String> h) {
        if (c.getSecretCiphertext() == null || c.getAuthType() == ConnectorAuth.NONE) return;
        String secret = cipher.decrypt(c.getSecretCiphertext());
        switch (c.getAuthType()) {
            case API_KEY_HEADER -> h.put(c.getAuthHeader() == null || c.getAuthHeader().isBlank() ? "X-API-Key" : c.getAuthHeader(), secret);
            case BEARER -> h.put("Authorization", "Bearer " + secret);
            case BASIC -> h.put("Authorization", "Basic " + Base64.getEncoder().encodeToString(secret.getBytes(StandardCharsets.UTF_8)));
            default -> { }
        }
    }

    /**
     * SANDBOX simulator — deterministic and clearly labelled (outcome SIMULATED). config: failureMode
     * NONE | ALWAYS_FAIL | FAIL_FIRST_ATTEMPT | HTTP_500 | TIMEOUT, latencyMs (≤ 3000), responseBody.
     */
    CallResult simulate(Connector c, int attempt, String requestBody) {
        Map<String, Object> cfg = Json.map(c.getConfig());
        long latency = Math.min(3000, Math.max(0, toLong(cfg.get("latencyMs"))));
        if (latency > 0) {
            try { Thread.sleep(latency); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }
        String mode = String.valueOf(cfg.getOrDefault("failureMode", "NONE")).toUpperCase(Locale.ROOT);
        switch (mode) {
            case "ALWAYS_FAIL", "HTTP_500" -> { return new CallResult("HTTP_ERROR", 500, Map.of("error", "simulated failure"), latency, "Simulated HTTP 500.", true, true); }
            case "TIMEOUT" -> { return new CallResult("TIMEOUT", null, null, latency, "Simulated timeout.", true, true); }
            case "FAIL_FIRST_ATTEMPT" -> { if (attempt <= 1) return new CallResult("HTTP_ERROR", 503, Map.of("error", "simulated transient failure"), latency, "Simulated HTTP 503 (first attempt).", true, true); }
            default -> { }
        }
        // The configured response is returned as the body itself, so a workflow behaves the same when the
        // connector is switched to a live system; the step output carries "simulated": true separately.
        Object body = cfg.getOrDefault("responseBody", Map.of("ok", true));
        if (body instanceof String str && !str.isBlank()) body = Json.any(str);
        return new CallResult("SIMULATED", 200, body, latency, null, true, false);
    }

    private static long toLong(Object o) {
        try { return o == null ? 0 : (long) Double.parseDouble(String.valueOf(o)); } catch (NumberFormatException e) { return 0; }
    }

    private CallResult record(Connector c, String method, String path, UUID executionId, String nodeId, String purpose, CallResult r) {
        Instant now = clock.instant();
        String p = path;
        int q = p.indexOf('?');
        if (q >= 0) p = p.substring(0, q); // query strings may carry secrets — never stored
        calls.save(ConnectorCall.create().setOrgId(c.getOrgId()).setConnectorId(c.getId()).setExecutionId(executionId).setNodeId(nodeId)
                .setPurpose(purpose).setMethod(method == null ? "GET" : method.toUpperCase(Locale.ROOT)).setPath(p.length() > 300 ? p.substring(0, 300) : (p.isEmpty() ? "/" : p))
                .setStatusCode(r.status()).setOutcome(r.outcome()).setError(trim(r.error())).setDurationMs(r.durationMs())
                .setResponseBytes(r.body() == null ? null : Json.write(r.body()).length()).setCreatedAt(now));
        if (!"HEALTH_CHECK".equals(purpose)) updateStatus(c.getId(), r, false); // health checks decide after interpreting the answer
        return r;
    }

    /** Keeps the connector's status truthful (best effort: a concurrent edit wins). */
    /** Order systems test the connection with a real lookup; a good answer marks the connector connected (with evidence). */
    public void recordCheck(Connector c, CallResult r) { updateStatus(c.getId(), r, true); }

    private void updateStatus(UUID connectorId, CallResult r, boolean health) {
        Instant now = clock.instant();
        try {
            connectors.findById(connectorId).ifPresent(fresh -> {
                if (fresh.getStatus() == ConnectorStatus.DISABLED) return;
                if (r.ok()) {
                    fresh.setStatus(ConnectorStatus.CONNECTED).setLastSuccessAt(now).setLastError(null);
                } else if (health || !"HTTP_ERROR".equals(r.outcome()) || (r.status() != null && r.status() >= 500)) {
                    if (!"BLOCKED".equals(r.outcome()) || health) fresh.setStatus(ConnectorStatus.FAILING);
                    fresh.setLastError(trim(r.error()));
                }
                if (health) fresh.setLastCheckedAt(now);
                connectors.save(fresh);
            });
        } catch (org.springframework.dao.OptimisticLockingFailureException ignored) {
            // edited at the same moment; the next call/check records status again
        }
    }

    private static String trim(String s) {
        return s == null ? null : (s.length() > 500 ? s.substring(0, 500) : s);
    }

    static URI uri(String s) { return URI.create(s); }
}
