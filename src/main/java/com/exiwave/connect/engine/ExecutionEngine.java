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
 * bounded concurrency per instance, a fair share per organization, a hard execution deadline, a cap on node runs,
 * DAG-only graphs (validated on publish), bounded per-node retries for transient failures, per-node timeouts,
 * cooperative cancellation, a checkpoint after every step, and resumption of executions whose instance died.
 *
 * <p>Latency: a newly queued execution wakes the dispatcher right after its transaction commits, and a worker that
 * finishes claims the next one at once. The poll interval is only a safety net (measured before this change: with
 * 2 workers and a 1 s poll, at most 2 executions could start per second, so 40 runs fired together took 9.7 s at p50).</p>
 *
 * <p>Resuming after a restart never repeats a step whose effect is uncertain: before a step with side effects
 * (email, SMS, notification, writing API call, record or order update) runs, the checkpoint names it as in flight.
 * If the instance dies then, the execution fails with INTERRUPTED_UNCERTAIN and waits for a person to check and
 * Resume it; pure steps (conditions, transforms, lookups) are simply run again.</p>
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
    private final com.exiwave.connect.approval.ApprovalService approvals;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final String instanceId;
    private final Semaphore slots;
    private final ExecutorService pool;
    private final ExecutorService nodePool;
    /** Waits on the steps of a 'Do at the same time' (the steps themselves run on nodePool). */
    private final ExecutorService together = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "exi-wf-together"); t.setDaemon(true); return t; });
    private final AtomicLong processed = new AtomicLong();
    private final ExecutorService kicker = Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, "exi-wf-kick"); t.setDaemon(true); return t; });
    private final java.util.concurrent.atomic.AtomicBoolean kickPending = new java.util.concurrent.atomic.AtomicBoolean();
    private static final int MAX_RESUMES = 3;
    private static final int MAX_CHECKPOINT_CHARS = 64_000;

    public ExecutionEngine(ConnectProperties props, ConnectRepositories.Executions executions, ConnectRepositories.NodeExecutions nodeRuns,
                           ConnectRepositories.Workflows workflows, ConnectRepositories.Versions versions, ConnectRepositories.Requests requests,
                           ConnectRepositories.Heartbeats heartbeats, NodeHandlers handlers, ExecutionService executionService,
                           PlatformTransactionManager txm, Clock clock, MeterRegistry metrics, ExiWaveProperties core,
                           com.exiwave.connect.approval.ApprovalService approvals) {
        this.approvals = approvals;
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
        // one id per JVM start: a restarted container counts as a different (dead) owner for its old executions
        this.instanceId = cut(core.realtime().instanceId(), 48) + "-" + UUID.randomUUID().toString().substring(0, 8);
        int workers = Math.max(1, props.engine().workers());
        this.slots = new Semaphore(workers);
        this.pool = Executors.newFixedThreadPool(workers, r -> { Thread t = new Thread(r, "exi-wf-" + UUID.randomUUID().toString().substring(0, 4)); t.setDaemon(true); return t; });
        this.nodePool = Executors.newFixedThreadPool(workers * 2, r -> { Thread t = new Thread(r, "exi-wf-node"); t.setDaemon(true); return t; });
    }

    @PreDestroy
    void stop() {
        kicker.shutdown();
        pool.shutdown();
        nodePool.shutdown();
    }

    /** A new execution was queued (or a waiting one became due): look for work now instead of at the next poll. */
    @org.springframework.transaction.event.TransactionalEventListener(phase = org.springframework.transaction.event.TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onQueued(ExecutionQueued e) { kick(); }

    /** Published by {@link ExecutionService} whenever an execution enters QUEUED. */
    public record ExecutionQueued(UUID executionId) {}

    void kick() {
        if (!props.engine().enabled() || !kickPending.compareAndSet(false, true)) return;
        try {
            kicker.execute(() -> { kickPending.set(false); dispatch(); });
        } catch (RejectedExecutionException e) {
            kickPending.set(false);
        }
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
                    kick(); // claim the next queued execution right away (continuous drain)
                }
            });
        }
    }

    /** Claims the oldest due queued execution of an organization below its running share (SKIP LOCKED), marks it RUNNING and owned by this instance. */
    UUID claim() {
        return tx.execute(s -> {
            List<UUID> ids = executions.claimNextFair(clock.instant(), props.engine().maxRunningPerOrg());
            if (ids.isEmpty()) return null;
            WorkflowExecution e = executions.findById(ids.get(0)).orElse(null);
            if (e == null) return null;
            // resume_at is kept: a run waking from a Wait step uses it to know its wait is over (startedAt restarts the time limit)
            e.setStatus(ExecutionStatus.RUNNING).setStartedAt(clock.instant()).setClaimedBy(instanceId);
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

    /**
     * Executions owned by an instance that stopped sending heartbeats (crashed or redeployed) go back to the queue and
     * continue from their last checkpoint (at most {@value #MAX_RESUMES} times). Executions without an owner (started
     * before checkpoints existed) and still RUNNING long after their deadline are closed as TIMED_OUT, as before.
     */
    @Scheduled(fixedDelayString = "PT20S", initialDelayString = "PT30S")
    public void recover() {
        if (!props.engine().enabled()) return;
        Instant now = clock.instant();
        try {
            List<String> alive = new ArrayList<>(heartbeats.aliveSince(now.minus(Duration.ofSeconds(60))));
            alive.add(instanceId);
            for (WorkflowExecution e : executions.findRunningOwnedByOthers(alive)) {
                Boolean requeued = tx.execute(s -> executions.findById(e.getId()).filter(x -> x.getStatus() == ExecutionStatus.RUNNING && x.getClaimedBy() != null && !alive.contains(x.getClaimedBy())).map(x -> {
                    if (x.getResumeCount() >= MAX_RESUMES) return false;
                    x.setStatus(ExecutionStatus.QUEUED).setClaimedBy(null).setResumeCount(x.getResumeCount() + 1);
                    executions.save(x);
                    return true;
                }).orElse(null));
                if (Boolean.FALSE.equals(requeued))
                    finish(e.getId(), ExecutionStatus.FAILED, null, "RESUME_LIMIT", "The server running this execution stopped " + MAX_RESUMES + " times; it was not resumed again.", e.getNodeCount());
                if (Boolean.TRUE.equals(requeued)) {
                    log.warn("execution {} resumed: its instance {} stopped", e.getId(), e.getClaimedBy());
                    metrics.counter("exiwave.connect.execution.resumed").increment();
                }
            }
            if (!alive.isEmpty()) kick();
            Instant cutoff = now.minus(props.engine().maxExecutionTime()).minus(Duration.ofMinutes(2));
            for (WorkflowExecution e : executions.findStuckRunning(cutoff))
                if (e.getClaimedBy() == null)
                    finish(e.getId(), ExecutionStatus.TIMED_OUT, null, "INTERRUPTED", "The execution was interrupted (server restarted) and did not finish.", e.getNodeCount());
        } catch (RuntimeException ex) {
            log.warn("recovery sweep failed: {}", ex.toString());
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
                heartbeats.deleteOlderThan(now.minus(Duration.ofDays(1)));
            });
        } catch (RuntimeException e) {
            log.debug("heartbeat failed: {}", e.getClass().getSimpleName());
        }
    }

    // ---------------------------------------------------------------- execution
    /** Steps whose effect leaves ExiWave and can't be undone or safely repeated. */
    static boolean hasSideEffects(NodeType type, Node node) {
        return switch (type) {
            case SEND_EMAIL, SEND_SMS, SEND_NOTIFICATION, UPDATE_RECORD, ORDER_UPDATE -> true;
            case CALL_API -> {
                String m = node.cfg().get("method") == null ? "GET" : String.valueOf(node.cfg().get("method")).toUpperCase(Locale.ROOT);
                yield !(m.equals("GET") || m.equals("HEAD"));
            }
            default -> false; // logic, lookups; tickets, review tasks and alerts are idempotent per execution + step
        };
    }

    /** What the engine needs to continue an execution: saved after every step. */
    record Checkpoint(List<String> queue, List<String> visited, int seq, Map<String, Object> vars, String inFlight) {
        String json() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("v", 1); m.put("queue", queue); m.put("visited", visited); m.put("seq", seq); m.put("vars", vars); m.put("inFlight", inFlight);
            String s = Json.write(m);
            return s.length() <= MAX_CHECKPOINT_CHARS ? s : Json.write(Map.of("v", 1, "tooLarge", true, "seq", seq));
        }
        @SuppressWarnings("unchecked")
        static Checkpoint parse(String json) {
            if (json == null || json.isBlank()) return null;
            Map<String, Object> m = Json.map(json);
            if (Boolean.TRUE.equals(m.get("tooLarge"))) return new Checkpoint(null, null, ((Number) m.getOrDefault("seq", 0)).intValue(), null, null);
            return new Checkpoint((List<String>) m.getOrDefault("queue", List.of()), (List<String>) m.getOrDefault("visited", List.of()),
                    ((Number) m.getOrDefault("seq", 0)).intValue(), (Map<String, Object>) m.getOrDefault("vars", Map.of()), (String) m.get("inFlight"));
        }
    }

    void run(UUID id) {
        WorkflowExecution ex = executions.findById(id).orElse(null);
        if (ex == null || ex.getStatus() != ExecutionStatus.RUNNING) return;
        MDC.put("executionId", id.toString());
        MDC.put("orgId", String.valueOf(ex.getOrgId()));
        MDC.put("workflowId", String.valueOf(ex.getWorkflowId()));
        try {
            long t0 = System.nanoTime();
            String defJson = ex.getVersionId() != null ? versions.findById(ex.getVersionId()).map(WorkflowVersion::getDefinition).orElse(null) : ex.getDefinition();
            if (defJson == null) { finish(id, ExecutionStatus.FAILED, null, "NO_DEFINITION", "The workflow version could not be loaded.", 0); return; }
            WorkflowDefinition def = WorkflowService.definition(defJson);
            String name = workflows.findById(ex.getWorkflowId()).map(Workflow::getName).orElse("workflow");
            Instant deadline = ex.getStartedAt().plus(props.engine().maxExecutionTime());   // startedAt restarts when a waiting run is claimed again
            ExecutionContext ctx = new ExecutionContext(ex, name, Json.map(ex.getInput()), requests.findByExecutionId(id).orElse(null), deadline);

            Node trigger = def.trigger();
            if (trigger == null) { finish(id, ExecutionStatus.FAILED, null, "NO_TRIGGER", "The workflow has no trigger.", 0); return; }
            Map<String, List<Edge>> outgoing = new HashMap<>();
            for (Edge e : def.edges()) outgoing.computeIfAbsent(e.source(), k -> new ArrayList<>()).add(e);

            Deque<String> queue;
            Set<String> visited;
            int seq;
            Checkpoint cp = Checkpoint.parse(ex.getCheckpoint());
            if (cp == null) {
                queue = new ArrayDeque<>(List.of(trigger.id()));
                visited = new LinkedHashSet<>();
                seq = 0;
            } else {
                // continue an interrupted (or manually resumed) execution from its last checkpoint
                if (cp.queue() == null) { finish(id, ExecutionStatus.FAILED, ctx, "RESUME_UNSAFE", "The execution's saved state was too large to continue it safely. Use Retry to start it again.", cp.seq()); return; }
                if (cp.inFlight() != null) {
                    Node n = def.node(cp.inFlight());
                    String label = n == null || n.label() == null || n.label().isBlank() ? cp.inFlight() : n.label();
                    finish(id, ExecutionStatus.FAILED, ctx, "INTERRUPTED_UNCERTAIN", "The server stopped while step \"" + label
                            + "\" was running, so ExiWave can't tell whether it finished (an email, message or update may already have gone out). Check it, then use Resume to run that step again.", cp.seq());
                    return;
                }
                queue = new ArrayDeque<>(cp.queue());
                visited = new LinkedHashSet<>(cp.visited());
                seq = cp.seq();
                ctx.userVars().putAll(cp.vars());
                for (NodeExecution r : nodeRuns.findByExecutionIdOrderBySeq(id)) {
                    if (!visited.contains(r.getNodeId())) continue;
                    Object out = r.getOutput() == null ? null : Json.any(r.getOutput());
                    if (out instanceof Map<?, ?> m && Boolean.TRUE.equals(m.get("truncated"))) {
                        finish(id, ExecutionStatus.FAILED, ctx, "RESUME_UNSAFE", "Step \"" + r.getLabel() + "\" produced more data than is kept, so the execution can't continue from where it stopped. Use Retry to start it again.", seq);
                        return;
                    }
                    ctx.nodeOutput(r.getNodeId(), out);
                }
                log.info("execution {} continues from step {} (resume {})", id, seq, ex.getResumeCount());
            }
            // Loops are refused on publish and each step runs at most once (visited set), so a run never needs more steps
            // than the workflow has (≤ 500); a few extra allow steps re-run by Resume. max-node-runs stays as a floor.
            final int stepLimit = Math.max(props.engine().maxNodeRuns(), def.nodes().size() + 5);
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
                if (seq >= stepLimit) {
                    finish(id, ExecutionStatus.FAILED, ctx, "LIMIT_EXCEEDED", "The execution exceeded " + stepLimit + " steps.", seq);
                    return;
                }
                Node node = def.node(nodeId);
                NodeType type = node == null ? null : NodeType.parse(node.type()).orElse(null);
                if (type == null) { finish(id, ExecutionStatus.FAILED, ctx, "INVALID_DEFINITION", "Unknown step " + nodeId + ".", seq); return; }

                // 23 Dec (workflow audit F7): Wait — park the run (no worker, no transaction) and come back to this step later
                Step waited = null;
                if (type == NodeType.WAIT && !ex.isTestRun()) {
                    Instant wake = ex.getResumeAt();
                    boolean done = wake != null && cp != null && cp.queue() != null && !cp.queue().isEmpty() && nodeId.equals(cp.queue().get(0)) && !clock.instant().isBefore(wake);
                    if (!done) {
                        Instant until = clock.instant().plus(waitDuration(node.cfg()));
                        List<String> q = prepend(nodeId, queue);
                        List<String> v = without(visited, nodeId);
                        final int seqNow = seq;
                        tx.executeWithoutResult(s -> {
                            executions.saveCheckpoint(id, new Checkpoint(q, v, seqNow, ctx.userVars(), null).json(), seqNow);
                            executions.sleepUntil(id, until);
                        });
                        log.info("execution {} waits at step {} until {}", id, nodeId, until);
                        return;
                    }
                    waited = new Step(new NodeHandlers.NodeResult("out", Map.of("waitedUntil", wake.toString())), null, 1, wake, clock.instant());
                }
                List<Node> together = type == NodeType.PARALLEL ? outgoing.getOrDefault(node.id(), List.of()).stream().filter(e -> "each".equals(e.port()))
                        .map(e -> def.node(e.target())).filter(Objects::nonNull).limit(5).toList() : List.of();
                boolean sideEffectsTogether = together.stream().anyMatch(k -> NodeType.parse(k.type()).map(kt -> hasSideEffects(kt, k)).orElse(false));
                if ((hasSideEffects(type, node) || sideEffectsTogether) && !ex.isTestRun()) {
                    // in flight: if this instance dies now, the step is not repeated blindly
                    List<String> q = new ArrayList<>(queue); q.add(0, nodeId);
                    List<String> v = new ArrayList<>(visited); v.remove(nodeId);
                    checkpoint(id, new Checkpoint(q, v, seq, ctx.userVars(), nodeId), seq);
                }
                Step step = waited != null ? waited : type == NodeType.PARALLEL ? runTogether(id, node, together, ctx, deadline, visited, seq) : runNode(node, type, ctx, deadline);
                if (type == NodeType.PARALLEL) seq += together.size();
                if (step.failure == null && com.exiwave.connect.approval.ApprovalService.WAIT_PORT.equals(step.result.port())) {
                    // Approval requested: park the execution (no worker, no transaction held) and come back to this step
                    // when people decide or the deadline passes; it then returns approved / rejected / expired.
                    List<String> q = new ArrayList<>(queue); q.add(0, nodeId);
                    List<String> v = new ArrayList<>(visited); v.remove(nodeId);
                    final int seqNow = seq;
                    tx.executeWithoutResult(s -> {
                        executions.saveCheckpoint(id, new Checkpoint(q, v, seqNow, ctx.userVars(), null).json(), seqNow);
                        executions.park(id, ExecutionStatus.WAITING_APPROVAL);
                    });
                    approvals.requeueIfDecided(id, nodeId);
                    log.info("execution {} waits for approval at step {}", id, nodeId);
                    return;
                }
                seq++;
                Object output = step.failure != null ? failureOutput(step.failure) : step.result.output();
                String port = step.failure == null ? step.result.port() : "error";
                List<Edge> next = outgoing.getOrDefault(node.id(), List.of()).stream().filter(e -> e.port().equals(port)).toList();
                next.forEach(e -> queue.add(e.target()));
                NodeExecution run = NodeExecution.create().setExecutionId(id).setNodeId(node.id()).setNodeType(type.name()).setLabel(cut(node.label(), 120))
                        .setStatus(step.failure == null ? NodeRunStatus.SUCCEEDED : NodeRunStatus.FAILED).setAttempts(step.attempts)
                        .setPort(port).setOutput(capJson(output)).setError(step.failure == null ? null : cut(step.failure.code() + ": " + step.failure.getMessage(), 500))
                        .setStartedAt(step.started).setFinishedAt(step.finished).setDurationMs(Duration.between(step.started, step.finished).toMillis()).setSeq(seq);
                ctx.nodeOutput(node.id(), output);
                boolean failedHere = step.failure != null && next.isEmpty();
                // the step's record and the checkpoint after it are written together
                Checkpoint after = failedHere
                        ? new Checkpoint(prepend(nodeId, queue), without(visited, nodeId), seq, ctx.userVars(), null) // Resume re-runs the failed step
                        : new Checkpoint(new ArrayList<>(queue), new ArrayList<>(visited), seq, ctx.userVars(), null);
                final int seqNow = seq;
                tx.executeWithoutResult(s -> { nodeRuns.save(run); executions.saveCheckpoint(id, after.json(), seqNow); });
                metrics.counter("exiwave.connect.node", "type", type.name(), "outcome", step.failure == null ? "ok" : "failed").increment();
                log.debug("step {} ({}) -> {} in {} ms", node.id(), type, port, run.getDurationMs());

                if (failedHere) {
                    String label = node.label() == null || node.label().isBlank() ? type.label() : node.label();
                    finish(id, ExecutionStatus.FAILED, ctx, step.failure.code(), "Step \"" + label + "\" failed: " + step.failure.getMessage(), seq);
                    return;
                }
                lastOutput = output;
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("vars", ctx.userVars());
            out.put("lastOutput", lastOutput);
            finishWith(id, ExecutionStatus.SUCCEEDED, out, null, null, seq);
            metrics.timer("exiwave.connect.execution").record(Duration.ofNanos(System.nanoTime() - t0));
        } finally {
            MDC.remove("executionId");
            MDC.remove("orgId");
            MDC.remove("workflowId");
        }
    }

    /** Wait step: how long (1 minute – 30 days). */
    static Duration waitDuration(Map<String, Object> c) {
        long a;
        try { a = Long.parseLong(String.valueOf(c.getOrDefault("amount", "0")).trim()); } catch (NumberFormatException e) { a = 0; }
        Duration d = switch (String.valueOf(c.getOrDefault("unit", "MINUTES"))) { case "HOURS" -> Duration.ofHours(a); case "DAYS" -> Duration.ofDays(a); default -> Duration.ofMinutes(a); };
        if (d.compareTo(Duration.ofMinutes(1)) < 0) return Duration.ofMinutes(1);
        return d.compareTo(Duration.ofDays(30)) > 0 ? Duration.ofDays(30) : d;
    }

    /**
     * 23 Dec ("Do at the same time", workflow audit F7/F8): runs the steps connected to 'each' side by side, waits for all,
     * records each one, and answers for the Parallel step: 'done', or 'error' if any failed.
     */
    private Step runTogether(UUID executionId, Node parallel, List<Node> steps, ExecutionContext ctx, Instant deadline, Set<String> visited, int seq) {
        Instant started = clock.instant();
        List<java.util.concurrent.CompletableFuture<Step>> futures = new ArrayList<>();
        for (Node k : steps) {
            NodeType kt = NodeType.parse(k.type()).orElse(null);
            ExecutionContext own = ctx.fork();
            futures.add(java.util.concurrent.CompletableFuture.supplyAsync(() -> kt == null
                    ? new Step(null, new NodeFailure("INVALID_DEFINITION", "Unknown step.", false), 1, clock.instant(), clock.instant())
                    : runNode(k, kt, own, deadline), together));
        }
        Map<String, Object> outcome = new LinkedHashMap<>();
        List<NodeExecution> runs = new ArrayList<>();
        int s = seq;
        boolean anyFailed = false;
        for (int i = 0; i < steps.size(); i++) {
            Node k = steps.get(i);
            Step st = futures.get(i).join();
            Object out = st.failure != null ? failureOutput(st.failure) : st.result.output();
            ctx.nodeOutput(k.id(), out);
            visited.add(k.id());
            anyFailed |= st.failure != null;
            outcome.put(k.id(), st.failure == null ? "ok" : "failed");
            runs.add(NodeExecution.create().setExecutionId(executionId).setNodeId(k.id()).setNodeType(k.type()).setLabel(cut(k.label(), 120))
                    .setStatus(st.failure == null ? NodeRunStatus.SUCCEEDED : NodeRunStatus.FAILED).setAttempts(st.attempts)
                    .setPort(st.failure == null ? st.result.port() : "error").setOutput(capJson(out))
                    .setError(st.failure == null ? null : cut(st.failure.code() + ": " + st.failure.getMessage(), 500))
                    .setStartedAt(st.started).setFinishedAt(st.finished).setDurationMs(Duration.between(st.started, st.finished).toMillis()).setSeq(++s));
        }
        tx.executeWithoutResult(x -> runs.forEach(nodeRuns::save));
        Map<String, Object> out = Map.of("steps", outcome);
        if (anyFailed) {
            List<String> failed = outcome.entrySet().stream().filter(e -> "failed".equals(e.getValue())).map(Map.Entry::getKey).toList();
            return new Step(null, new NodeFailure("STEP_FAILED", failed.size() + " of " + steps.size() + " steps failed: " + String.join(", ", failed) + ".", false, out), 1, started, clock.instant());
        }
        return new Step(new NodeHandlers.NodeResult("done", out), null, 1, started, clock.instant());
    }

    private static List<String> prepend(String first, Collection<String> rest) { List<String> l = new ArrayList<>(); l.add(first); l.addAll(rest); return l; }
    private static List<String> without(Collection<String> c, String x) { List<String> l = new ArrayList<>(c); l.remove(x); return l; }

    private void checkpoint(UUID id, Checkpoint cp, int nodes) {
        tx.executeWithoutResult(s -> executions.saveCheckpoint(id, cp.json(), nodes));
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
