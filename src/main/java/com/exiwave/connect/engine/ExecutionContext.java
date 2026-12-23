package com.exiwave.connect.engine;

import com.exiwave.connect.domain.ServiceRequest;
import com.exiwave.connect.domain.WorkflowExecution;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Mutable state of one running execution. {@link #vars()} is what templates see:
 * input, vars, nodes.&lt;id&gt;.output, request, execution, workflow.
 */
public final class ExecutionContext {
    private final WorkflowExecution execution;
    private final String workflowName;
    private final Map<String, Object> input;
    private final Map<String, Object> vars = new LinkedHashMap<>();
    private final Map<String, Object> nodes = new LinkedHashMap<>();
    private final Instant deadline;
    private ServiceRequest request;
    private int attempt = 1;
    /** Business chat: the conversation engine's template context and its live variables (see {@link #conversation}). */
    private Map<String, Object> chatContext;
    private Map<String, Object> chatVars;

    public ExecutionContext(WorkflowExecution execution, String workflowName, Map<String, Object> input, ServiceRequest request, Instant deadline) {
        this.execution = execution;
        this.workflowName = workflowName;
        this.input = input;
        this.request = request;
        this.deadline = deadline;
    }

    /**
     * 23 Dec ("Do at the same time"): a copy for one of several steps running side by side — same inputs and the results so
     * far, its own attempt counter, so the steps don't step on each other.
     */
    public ExecutionContext fork() {
        ExecutionContext c = new ExecutionContext(execution, workflowName, input, request, deadline);
        c.vars.putAll(vars);
        c.nodes.putAll(nodes);
        c.chatContext = chatContext;
        c.chatVars = chatVars;
        return c;
    }

    /** Context for a logic/action step inside a business chat: templates see input, vars, nodes, customer and business. */
    public static ExecutionContext conversation(WorkflowExecution execution, String workflowName, Map<String, Object> chatContext,
                                                Map<String, Object> chatVars, Instant deadline) {
        ExecutionContext c = new ExecutionContext(execution, workflowName, Map.of(), null, deadline);
        c.chatContext = chatContext;
        c.chatVars = chatVars;
        return c;
    }

    public WorkflowExecution execution() { return execution; }
    public UUID executionId() { return execution.getId(); }
    public UUID orgId() { return execution.getOrgId(); }
    public boolean dryRun() { return execution.isTestRun(); }
    public Instant deadline() { return deadline; }
    public ServiceRequest request() { return request; }
    public void request(ServiceRequest r) { this.request = r; }
    public int attempt() { return attempt; }
    void attempt(int a) { this.attempt = a; }
    public Map<String, Object> userVars() { return chatVars != null ? chatVars : vars; }
    /** True for a step running inside a business chat (no long waits allowed there). */
    public boolean isConversation() { return chatContext != null; }

    public void nodeOutput(String nodeId, Object output) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("output", output);
        nodes.put(nodeId, m);
    }

    public Map<String, Object> vars() {
        Map<String, Object> ctx = new LinkedHashMap<>();
        if (chatContext != null) ctx.putAll(chatContext);
        else {
            ctx.put("input", input);
            ctx.put("vars", vars);
            ctx.put("nodes", nodes);
        }
        Map<String, Object> ex = new LinkedHashMap<>();
        ex.put("id", execution.getId().toString());
        ex.put("trigger", execution.getTriggerType());
        ex.put("test", execution.isTestRun());
        ctx.put("execution", ex);
        ctx.put("workflow", Map.of("id", execution.getWorkflowId().toString(), "name", workflowName, "version", execution.getVersionNo()));
        if (request != null) {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("id", request.getId().toString());
            r.put("reference", request.getReference());
            r.put("status", request.getStatus().name());
            r.put("applicantId", request.getApplicantId() == null ? null : request.getApplicantId().toString());
            r.put("serviceId", request.getServiceId().toString());
            r.put("data", com.exiwave.connect.support.Json.map(request.getData()));
            ctx.put("request", r);
        }
        return ctx;
    }
}
