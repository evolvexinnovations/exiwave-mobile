package com.exiwave.connect;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;
import java.util.List;

/**
 * Configuration for ExiWave Connect ({@code exiwave.connect.*}).
 *
 * @param secretKey            base64 AES-256 key used to encrypt connector credentials and webhook secrets.
 *                             Blank = credentials cannot be stored (connectors without secrets still work).
 * @param platformAdminPhones  E.164 numbers granted SUPER_ADMIN at startup (bootstrap only; grants are audited).
 * @param allowPrivateNetwork  allow outbound calls to loopback/private addresses (dev/test only — SSRF guard).
 * @param allowHttp            allow plain-http outbound URLs (dev/test only).
 * @param publicBaseUrl        externally reachable API base (used to render webhook URLs).
 */
@ConfigurationProperties(prefix = "exiwave.connect")
public record ConnectProperties(String secretKey, List<String> platformAdminPhones, boolean allowPrivateNetwork,
                                boolean allowHttp, String publicBaseUrl, Engine engine, Http http) {
    public ConnectProperties {
        if (platformAdminPhones == null) platformAdminPhones = List.of();
        if (engine == null) engine = new Engine(true, 2, Duration.ofSeconds(1), Duration.ofMinutes(5), 200, 5, Duration.ofSeconds(30), 500, null, 0);
        if (http == null) http = new Http(Duration.ofSeconds(5), Duration.ofSeconds(15), 262_144);
        if (publicBaseUrl == null || publicBaseUrl.isBlank()) publicBaseUrl = "https://api.exiwave.org";
    }

    /**
     * @param enabled            run the execution worker in this instance
     * @param workers            concurrent executions per instance (bounded pool)
     * @param pollInterval       how often idle workers look for queued executions
     * @param maxExecutionTime   hard deadline for one execution (TIMED_OUT afterwards)
     * @param maxNodeRuns        upper bound of node runs in one execution (loop / fan-out guard)
     * @param maxRetryAttempts   upper bound for per-node retry policies
     * @param maxRetryBackoff    upper bound for per-node retry backoff
     * @param maxQueued          per-organization queued+running cap (back-pressure)
     * @param chatTurnBudget     wall-clock budget for the automatic steps that answer one customer message (default 30 s)
     * @param maxRunningPerOrg   executions one organization may have RUNNING at once across all instances, so one busy
     *                           business cannot take every worker (default = workers, i.e. no cap on a single instance)
     */
    public record Engine(boolean enabled, int workers, Duration pollInterval, Duration maxExecutionTime, int maxNodeRuns,
                         int maxRetryAttempts, Duration maxRetryBackoff, int maxQueued, Duration chatTurnBudget, int maxRunningPerOrg) {
        public Engine {
            if (chatTurnBudget == null || chatTurnBudget.isZero() || chatTurnBudget.isNegative()) chatTurnBudget = Duration.ofSeconds(30);
            if (maxRunningPerOrg <= 0) maxRunningPerOrg = Math.max(1, workers);
        }
    }

    public record Http(Duration connectTimeout, Duration requestTimeout, int maxResponseBytes) {}
}
