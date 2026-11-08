package com.exiwave.connect.engine;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.connect.ConnectProperties;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.connect.workflow.WorkflowService;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Database-backed workflow engine (no extra infrastructure — see ADR-C03). Queued executions are claimed
 * with {@code FOR UPDATE SKIP LOCKED}, so several ECS tasks can run workers safely. Guarantees:
 * bounded concurrency per instance, a hard execution deadline, a cap on node runs, DAG-only graphs
 * (validated on publish), bounded per-node retries for transient failures, per-node timeouts,
 * cooperative cancellation, and recovery of executions orphaned by a crashed instance.
 */
@Component
public class ExecutionEngine {
    private static final Logger log = LoggerFactory.getLogger(ExecutionEngine.class);
    private static final int MAX_OUTPUT_CHARS = 16_000;

    private final ConnectProperties props;
    private final ConnectRepositories.Executions executions;
    private final ConnectRepositories.NodeExecutions nodeRuns;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Versions versions;
    private final ConnectRepositories.Requests requests;
    private final ConnectRepositories.Heartbeats heartbeats;
    private final NodeHandlers handlers;
    private final ExecutionService executionService;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final String instanceId;
    private final Semaphore slots;
    private final ExecutorService pool;
    private final ExecutorService nodePool;
    private final AtomicLong processed = new AtomicLong();

    public ExecutionEngine(ConnectProperties props, ConnectRepositories.Executions executions, ConnectRepositories.NodeExecutions nodeRuns,
                           ConnectRepositories.Workflows workflows, ConnectRepositories.Versions versions, ConnectRepositories.Requests requests,
                           ConnectRepositories.Heartbeats heartbeats, NodeHandlers handlers, ExecutionService executionService,
                           PlatformTransactionManager txm, Clock clock, MeterRegistry metrics, ExiWaveProperties core) {
        this.props = props;
        this.executions = executions;
        this.nodeRuns = nodeRuns;
        this.workflows = workflows;
        this.versions = versions;
        this.requests = requests;
        this.heartbeats = heartbeats;
        this.handlers = handlers;
        this.executionService = executionService;
        this.tx = new TransactionTemplate(txm);
        this.clock = clock;
        this.metrics = metrics;
        this.instanceId = core.realtime().instanceId();
        int workers = Math.max(1, props.engine().workers());
        this.slots = new Semaphore(workers);
        this.pool = Executors.newFixedThreadPool(workers, r -> { Thread t = new Thread(r, "exi-wf-" + UUID.randomUUID().toString().substring(0, 4)); t.setDaemon(true); return t; });
        this.nodePool = Executors.newFixedThreadPool(workers * 2, r -> { Thread t = new Thread(r, "exi-wf-node"); t.setDaemon(true); return t; });
    }

    @PreDestroy
    void stop() {
        pool.shutdown();
        nodePool.shutdown();
    }

    // ---------------------------------------------------------------- scheduling loops
    @Scheduled(fixedDelayString = "${exiwave.connect.engine.poll-interval:PT1S}", initialDelayString = "PT3S")
    public void dispatch() {
        if (!props.engine().enabled()) return;
        while (slots.tryAcquire()) {
            UUID id;
            try {
                id = claim();
            } catch (RuntimeException e) {
                slots.release();
                log.warn("execution claim failed: {}", e.getClass().getSimpleName());
                return;
            }
            if (id == null) { slots.release(); return; }
            pool.execute(() -> {
                try {
                    run(id);
                } catch (RuntimeException e) {
                    log.error("execution {} crashed", id, e);
                    finish(id, ExecutionStatus.FAILED, null, "ENGINE_ERROR", "The workflow engine hit an unexpected error.", 0);
                } finally {
                    processed.incrementAndGet();
                    slots.release();
                }
            });
        }
    }

    /** Claims the oldest queued execution (SKIP LOCKED) and marks it RUNNING. */
    UUID claim() {
        return tx.execute(s -> {
            List<UUID> ids = executions.claimNextQueued();
            if (ids.isEmpty()) return null;
            WorkflowExecution e = executions.findById(ids.get(0)).orElse(null);
            if (e == null) return null;
            e.setStatus(ExecutionStatus.RUNNING).setStartedAt(clock.instant());
            executions.save(e);
            return e.getId();
        });
    }

    @Scheduled(fixedDelayString = "PT15S", initialDelayString = "PT10S")
    public void schedules() {
        if (!props.engine().enabled()) return;
        try {
            tx.executeWithoutResult(s -> {
                Instant now = clock.instant();
                for (Workflow w : workflows.claimDueSchedules(now, 20)) {
                    Instant due = w.getNextRunAt();
                    try {
                        executionService.startInternal(w, "TRIGGER_SCHEDULE", Map.of("scheduledAt", due.toString()), "schedule:" + due.getEpochSecond(), null);
                    } catch (RuntimeException e) {
                        log.warn("scheduled run skipped for workflow {}: {}", w.getId(), e.getMessage());
                    }
                    Instant next;
                    if (w.getScheduleRule() != null) {
                        // calendar schedule: the next chosen day/time after now (a missed run is not repeated)
                        next = com.exiwave.connect.workflow.ScheduleRule.decode(w.getScheduleRule()).next(now.isAfter(due) ? now : due);
                    } else {
                        long interval = Math.max(300, w.getScheduleIntervalS() == null ? 3600 : w.getScheduleIntervalS());
                        next = due.plusSeconds(interval);
                        if (next.isBefore(now)) next = now.plusSeconds(interval); // skip missed windows instead of bursting
                    }
                    w.setNextRunAt(next);
                    workflows.save(w);
                }
            });
        } catch (RuntimeException e) {
            log.warn("schedule sweep failed: {}", e.getClass().getSimpleName());
        }
    }

    /** Executions left RUNNING by a crashed/redeployed instance are closed as TIMED_OUT. */
    @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT30S")
    public void recover() {
        Instant cutoff = clock.instant().minus(props.engine().maxExecutionTime()).minus(Duration.ofMinutes(2));
        try {
            for (WorkflowExecution e : executions.findStuckRunning(cutoff))
                finish(e.getId(), ExecutionStatus.TIMED_OUT, null, "INTERRUPTED", "The execution was interrupted (server restarted) and did not finish.", e.getNodeCount());
        } catch (RuntimeException ex) {
            log.warn("recovery sweep failed: {}", ex.getClass().getSimpleName());
        }
    }

    @Scheduled(fixedDelayString = "PT15S", initialDelayString = "PT2S")
    public void heartbeat() {
        if (!props.engine().enabled()) return;
        try {
            tx.executeWithoutResult(s -> {
                Instant now = clock.instant();
                EngineHeartbeat hb = heartbeats.findById(instanceId).orElseGet(() -> new EngineHeartbeat(instanceId, now));
                hb.beat(now, processed.get());
                heartbeats.save(hb);
            });
        } catch (RuntimeException e) {
            log.debug("heartbeat failed: {}", e.getClass().getSimpleName());
        }
    }

    // ---------------------------------------------------------------- execution
    void run(UUID id) {
        WorkflowExecution ex = executions.findById(id).orElse(null);
        if (ex == null || ex.getStatus() != ExecutionStatus.RUNNING) return;
        MDC.put("executionId", id.toString());
        try {
            long t0 = System.nanoTime();
            String defJson = ex.getVersionId() != null ? versions.findById(ex.getVersionId()).map(WorkflowVersion::getDefinition).orElse(null) : ex.getDefinition();
            if (defJson == null) { finish(id, ExecutionStatus.FAILED, null, "NO_DEFINITION", "The workflow version could not be loaded.", 0); return; }
            WorkflowDefinition def = WorkflowService.definition(defJson);
            String name = workflows.findById(ex.getWorkflowId()).map(Workflow::getName).orElse("workflow");
            Instant deadline = ex.getStartedAt().plus(props.engine().maxExecutionTime());
            ExecutionContext ctx = new ExecutionContext(ex, name, Json.map(ex.getInput()), requests.findByExecutionId(id).orElse(null), deadline);

            Node trigger = def.trigger();
            if (trigger == null) { finish(id, ExecutionStatus.FAILED, null, "NO_TRIGGER", "The workflow has no trigger.", 0); return; }
            Map<String, List<Edge>> outgoing = new HashMap<>();
            for (Edge e : def.edges()) outgoing.computeIfAbsent(e.source(), k -> new ArrayList<>()).add(e);

            Deque<String> queue = new ArrayDeque<>(List.of(trigger.id()));
            Set<String> visited = new HashSet<>();
            int seq = 0;
            Object lastOutput = null;
            while (!queue.isEmpty()) {
                if (clock.instant().isAfter(deadline)) {
                    finish(id, ExecutionStatus.TIMED_OUT, ctx, "EXECUTION_TIMEOUT", "The execution exceeded its time limit of " + props.engine().maxExecutionTime().toSeconds() + "s.", seq);
                    return;
                }
                if (executions.findById(id).map(WorkflowExecution::isCancelRequested).orElse(false)) {
                    finish(id, ExecutionStatus.CANCELLED, ctx, "CANCELLED", "Cancelled by a user.", seq);
                    return;
                }
                String nodeId = queue.poll();
                if (!visited.add(nodeId)) continue;
                if (seq >= props.engine().maxNodeRuns()) {
                    finish(id, ExecutionStatus.FAILED, ctx, "LIMIT_EXCEEDED", "The execution exceeded " + props.engine().maxNodeRuns() + " steps.", seq);
                    return;
                }
                Node node = def.node(nodeId);
                NodeType type = node == null ? null : NodeType.parse(node.type()).orElse(null);
                if (type == null) { finish(id, ExecutionStatus.FAILED, ctx, "INVALID_DEFINITION", "Unknown step " + nodeId + ".", seq); return; }

                Step step = runNode(node, type, ctx, deadline);
                seq++;
                Object output = step.failure != null ? failureOutput(step.failure) : step.result.output();
                nodeRuns.save(NodeExecution.create().setExecutionId(id).setNodeId(node.id()).setNodeType(type.name()).setLabel(cut(node.label(), 120))
                        .setStatus(step.failure == null ? NodeRunStatus.SUCCEEDED : NodeRunStatus.FAILED).setAttempts(step.attempts)
                        .setPort(step.failure == null ? step.result.port() : "error").setOutput(capJson(output)).setError(step.failure == null ? null : cut(step.failure.getMessage(), 500))
                        .setStartedAt(step.started).setFinishedAt(step.finished).setDurationMs(Duration.between(step.started, step.finished).toMillis()).setSeq(seq));
                ctx.nodeOutput(node.id(), output);
                metrics.counter("exiwave.connect.node", "type", type.name(), "outcome", step.failure == null ? "ok" : "failed").increment();

                String port = step.failure == null ? step.result.port() : "error";
                List<Edge> next = outgoing.getOrDefault(node.id(), List.of()).stream().filter(e -> e.port().equals(port)).toList();
                if (step.failure != null && next.isEmpty()) {
                    String label = node.label() == null || node.label().isBlank() ? type.label() : node.label();
                    finish(id, ExecutionStatus.FAILED, ctx, step.failure.code(), "Step \"" + label + "\" failed: " + step.failure.getMessage(), seq);
                    return;
                }
                next.forEach(e -> queue.add(e.target()));
                lastOutput = output;
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("vars", ctx.userVars());
            out.put("lastOutput", lastOutput);
            finishWith(id, ExecutionStatus.SUCCEEDED, out, null, null, seq);
            metrics.timer("exiwave.connect.execution").record(Duration.ofNanos(System.nanoTime() - t0));
        } finally {
            MDC.remove("executionId");
        }
    }

    private record Step(NodeHandlers.NodeResult result, NodeFailure failure, int attempts, Instant started, Instant finished) {}

    private Step runNode(Node node, NodeType type, ExecutionContext ctx, Instant deadline) {
        Instant started = clock.instant();
        int max = node.retry() == null ? 1 : Math.max(1, Math.min(node.retry().maxAttempts(), props.engine().maxRetryAttempts()));
        long backoff = node.retry() == null ? 0 : Math.max(0, Math.min(node.retry().backoffMs(), props.engine().maxRetryBackoff().toMillis()));
        long timeout = node.timeoutMs() == null ? 30_000 : Math.max(1000, Math.min(node.timeoutMs(), 60_000));
        NodeFailure failure = null;
        for (int attempt = 1; attempt <= max; attempt++) {
            ctx.attempt(attempt);
            long remaining = Duration.between(clock.instant(), deadline).toMillis();
            if (remaining <= 0) { failure = new NodeFailure("EXECUTION_TIMEOUT", "No time left in the execution.", false); break; }
            Future<NodeHandlers.NodeResult> f = nodePool.submit(() -> handlers.execute(node, type, ctx));
            try {
                NodeHandlers.NodeResult r = f.get(Math.min(timeout, remaining), TimeUnit.MILLISECONDS);
                return new Step(r, null, attempt, started, clock.instant());
            } catch (TimeoutException e) {
                f.cancel(true);
                failure = new NodeFailure("STEP_TIMEOUT", "The step did not finish within " + timeout + " ms.", true);
            } catch (ExecutionException e) {
                failure = e.getCause() instanceof NodeFailure nf ? nf : unexpected(e.getCause());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                failure = new NodeFailure("INTERRUPTED", "Interrupted.", false);
                break;
            }
            if (!failure.retryable() || attempt == max) break;
            long wait = Math.min(backoff * (1L << (attempt - 1)), props.engine().maxRetryBackoff().toMillis());
            if (clock.instant().plusMillis(wait).isAfter(deadline)) break;
            try {
                Thread.sleep(wait);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        return new Step(null, failure, ctx.attempt(), started, clock.instant());
    }

    private NodeFailure unexpected(Throwable t) {
        log.error("unexpected node error", t);
        return new NodeFailure("STEP_ERROR", "The step hit an unexpected error.", false);
    }

    private static Object failureOutput(NodeFailure f) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("error", f.getMessage());
        m.put("code", f.code());
        if (f.output() != null) m.put("details", f.output());
        return m;
    }

    private void finish(UUID id, ExecutionStatus status, ExecutionContext ctx, String code, String message, int nodes) {
        Map<String, Object> out = ctx == null ? null : Map.of("vars", ctx.userVars());
        finishWith(id, status, out, code, message, nodes);
    }

    private void finishWith(UUID id, ExecutionStatus status, Object output, String code, String message, int nodes) {
        tx.executeWithoutResult(s -> executions.findById(id).ifPresent(e -> {
            if (e.getStatus().terminal()) return;
            Instant now = clock.instant();
            e.setStatus(status).setFinishedAt(now).setErrorCode(code).setErrorMessage(cut(message, 500)).setNodeCount(nodes)
                    .setOutput(output == null ? null : capJson(output));
            if (e.getStartedAt() != null) e.setDurationMs(Duration.between(e.getStartedAt(), now).toMillis());
            executions.save(e);
            if (status != ExecutionStatus.SUCCEEDED && !e.isTestRun()) requests.findByExecutionId(id).ifPresent(r -> {
                if (r.getStatus() == RequestStatus.SUBMITTED) {
                    r.setStatus(RequestStatus.FAILED).setStatusNote("Processing could not be completed. Our team has been notified.").setUpdatedAt(now);
                    requests.save(r);
                }
            });
            metrics.counter("exiwave.connect.execution.finished", "status", status.name()).increment();
        }));
    }

    static String capJson(Object o) {
        String s = Json.write(o);
        return s.length() <= MAX_OUTPUT_CHARS ? s : Json.write(Map.of("truncated", true, "preview", s.substring(0, 2000)));
    }

    private static String cut(String s, int max) {
        return s == null ? null : (s.length() > max ? s.substring(0, max) : s);
    }

    public long processed() { return processed.get(); }
    public String instanceId() { return instanceId; }
}
