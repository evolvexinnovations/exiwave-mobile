package com.exiwave.connect.conversation;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.catalog.CatalogService;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Workflow;
import com.exiwave.connect.engine.NodeHandlers;
import com.exiwave.connect.engine.NodeHandlers.NodeResult;
import com.exiwave.connect.workflow.*;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.util.*;

/**
 * Console chat simulator: replays a scripted conversation against a workflow's DRAFT with the real
 * {@link ConversationEngine}. Read-only — nothing is sent, no connector is called, no task is created; the org's
 * published catalog is read so product lists look real.
 */
@Service
public class ConversationSimulator {
    /** {@code label} is display-only (what the tapped option said); the engine acts on {@code choice}. */
    public record SimMessage(@Size(max = 1000) String text, @Size(max = 64) String choice, @Size(max = 64) String token, @Size(max = 120) String label) {}
    /** {@code liveLookups} (23 Dec): run read-only lookups (GET Call API, order lookup) against the real systems. */
    public record SimulateRequest(@NotNull @Size(min = 1, max = 40) List<@Valid SimMessage> messages, boolean liveLookups) {
        public SimulateRequest(List<SimMessage> messages) { this(messages, false); }
    }
    public record Line(String from, Map<String, Object> body, String note) {}
    public record SimulateResult(List<Line> transcript, List<ConversationEngine.Trace> trace, String status, String waitingNode,
                                 Map<String, Object> vars, WorkflowValidator.Result validation) {}

    private static final SecureRandom RANDOM = new SecureRandom();

    private final ConnectAccess access;
    private final WorkflowService workflows;
    private final CatalogService catalog;
    private final ConnectRepositories.BusinessAccounts businesses;
    @org.springframework.beans.factory.annotation.Autowired private NodeHandlers handlers;
    @org.springframework.beans.factory.annotation.Autowired private com.exiwave.common.ratelimit.RateLimiter rateLimiter;
    @org.springframework.beans.factory.annotation.Autowired private com.exiwave.common.audit.AuditService audit;

    public ConversationSimulator(ConnectAccess access, WorkflowService workflows, CatalogService catalog, ConnectRepositories.BusinessAccounts businesses) {
        this.access = access;
        this.workflows = workflows;
        this.catalog = catalog;
        this.businesses = businesses;
    }

    @Transactional   // 23 Dec: a live lookup records its call (connector_call) and an audit entry
    public SimulateResult simulate(AuthenticatedUser me, UUID orgId, UUID workflowId, SimulateRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        Workflow w = workflows.load(ctx, workflowId);
        WorkflowDefinition def = WorkflowService.definition(w.getDraftDefinition());
        WorkflowValidator.Result validation = workflows.validate(ctx.orgId(), def);
        Node trigger = def.trigger();
        NodeType tt = trigger == null ? null : NodeType.parse(trigger.type()).orElse(null);
        if (tt == null || !tt.isConversationTrigger()) throw ApiException.badRequest("Only conversation workflows (Greeting, Keyword, Any Message or Catalog Selection trigger) can be simulated as a chat.");

        Map<String, Object> business = new LinkedHashMap<>();
        Object bid = trigger.cfg().get("businessAccountId");
        BusinessAccount b = null;
        try { b = bid == null ? null : businesses.findByIdAndOrgId(UUID.fromString(String.valueOf(bid)), ctx.orgId()).orElse(null); } catch (IllegalArgumentException ignored) { }
        business.put("name", b == null ? ctx.org().getName() : b.getDisplayName());
        if (b != null) business.put("handle", b.getHandle());
        Map<String, Object> customer = Map.of("userId", "simulated-customer", "name", "Test customer");

        boolean live = req.liveLookups() && def.nodes().stream().anyMatch(n -> NodeType.parse(n.type()).map(t -> t.readOnly(n.cfg())).orElse(false));
        if (live) {   // calls the business's own systems: builders only, rate-limited, audited
            access.require(me, orgId, Permission.WORKFLOW_EDIT);
            rateLimiter.check("connect:simulate-live:" + me.userId(), 60, java.time.Duration.ofHours(1));
            audit.recordOrg(orgId, me.userId(), me.deviceId(), "WORKFLOW_SIMULATED_LIVE", "workflow", workflowId.toString(), "SUCCESS", null);
        }
        List<String> notes = new ArrayList<>();
        ConversationEngine engine = new ConversationEngine(def, effects(ctx.orgId(), workflowId, ctx.org().getAllowedLinkDomains(), def, live, notes), customer, business);
        List<Line> transcript = new ArrayList<>();
        List<ConversationEngine.Trace> trace = new ArrayList<>();
        ConversationEngine.State state = null;

        for (SimMessage m : req.messages()) {
            Map<String, Object> said = new LinkedHashMap<>();
            if (m.text() != null) said.put("text", m.text());
            if (m.choice() != null) { said.put("choice", m.choice()); if (m.label() != null) said.put("label", m.label()); }
            transcript.add(new Line("customer", said, null));
            ConversationEngine.Turn turn;
            if (state == null || state.status() != ConversationEngine.Status.WAITING) {
                if (state != null && state.status() == ConversationEngine.Status.RESTART) {
                    transcript.add(new Line("system", null, "Main menu: in the live chat this opens the business's main-menu workflow. The simulator restarts this workflow."));
                }
                Map<String, Object> input = triggerInput(tt, trigger, m, ctx.orgId(), customer);
                if (input == null) {
                    transcript.add(new Line("system", null, describeMiss(tt, m)));
                    continue;
                }
                turn = engine.start(input);
            } else {
                // The simulator UI taps the latest options, so a choice without a token means "the current menu".
                ConversationEngine.Inbound in = m.choice() != null
                        ? ConversationEngine.Inbound.choice(m.choice(), m.token() == null ? state.token() : m.token())
                        : ConversationEngine.Inbound.text(m.text());
                turn = engine.resume(state, in);
                if (turn.state() != null && turn.state().status() == ConversationEngine.Status.RESTART) {
                    state = turn.state();
                    transcript.add(new Line("system", null, "Main menu tapped."));
                    turn = engine.start(Map.of("text", "menu", "customer", customer));
                }
            }
            for (Map<String, Object> r : turn.replies()) transcript.add(new Line("business", r, null));
            for (String n : notes) transcript.add(new Line("system", null, n));
            notes.clear();
            trace.addAll(turn.trace());
            state = turn.state();
            if (state != null && state.status() != ConversationEngine.Status.WAITING)
                transcript.add(new Line("system", null, switch (state.status()) {
                    case HANDOFF -> "Handed to your team (in the live chat a support task is opened).";
                    case FAILED -> "The flow stopped with an error.";
                    default -> "Conversation ended. The next message starts again.";
                }));
        }
        return new SimulateResult(transcript, trace, state == null ? "NOT_STARTED" : state.status().name(), state == null ? null : state.waitingNode(),
                state == null ? Map.of() : state.vars(), validation);
    }

    private Map<String, Object> triggerInput(NodeType tt, Node trigger, SimMessage m, UUID orgId, Map<String, Object> customer) {
        Map<String, Object> c = trigger.cfg();
        Map<String, Object> in = new LinkedHashMap<>();
        in.put("customer", customer);
        switch (tt) {
            case TRIGGER_GREETING -> {
                if (m.text() == null) return null;
                boolean entry = Boolean.TRUE.equals(c.get("entry")) || "true".equals(String.valueOf(c.get("entry")));
                if (!TriggerMatcher.isGreeting(m.text(), strings(c.get("greetings"))) && !(entry && TriggerMatcher.isMenuCommand(m.text()))) return null;
                in.put("text", m.text());
            }
            case TRIGGER_KEYWORD -> {
                String k = m.text() == null ? null : TriggerMatcher.keyword(m.text(), strings(c.get("keywords")), c.get("match") == null ? null : String.valueOf(c.get("match")));
                if (k == null) return null;
                in.put("text", m.text());
                in.put("keyword", k);
            }
            case TRIGGER_MESSAGE -> {
                if (m.text() == null) return null;
                in.put("text", m.text());
            }
            case TRIGGER_MENU_SELECTION -> {
                Map<String, Object> item = m.choice() == null ? null : catalog.publishedItem(orgId, m.choice());
                if (item == null) {
                    List<Map<String, Object>> any = catalog.published(orgId, null, "ANY", 1);
                    item = any.isEmpty() ? Map.of("id", "sample", "name", "Sample item") : any.get(0);
                }
                in.put("item", item);
            }
            default -> { return null; }
        }
        return in;
    }

    private static String describeMiss(NodeType tt, SimMessage m) {
        String said = m.text() == null ? "That tap" : "“" + m.text() + "”";
        return switch (tt) {
            case TRIGGER_GREETING -> said + " would not start this workflow: the whole message must be a greeting (e.g. Hi, Hello).";
            case TRIGGER_KEYWORD -> said + " would not start this workflow: it contains none of the keywords.";
            default -> said + " would not start this workflow.";
        };
    }

    /**
     * The simulator never calls the business's systems. For a "Call API" step it answers with placeholders for exactly the
     * fields later steps use ({{nodes.<id>.output.body.balance}} → "‹balance›"), so the owner sees where each value lands.
     */
    public static Map<String, Object> sampleBody(WorkflowDefinition def, String nodeId) {
        Map<String, Object> body = new LinkedHashMap<>();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\{\\{\\s*nodes\\." + java.util.regex.Pattern.quote(nodeId) + "\\.output\\.body\\.([A-Za-z0-9_.]{1,80})\\s*}}")
                .matcher(String.valueOf(def.nodes().stream().map(Node::cfg).toList()));
        while (m.find()) {
            String[] parts = m.group(1).split("\\.");
            Map<String, Object> cur = body;
            for (int i = 0; i < parts.length - 1; i++) {
                Object next = cur.computeIfAbsent(parts[i], k -> new LinkedHashMap<String, Object>());
                if (!(next instanceof Map)) break;
                @SuppressWarnings("unchecked") Map<String, Object> nm = (Map<String, Object>) next;
                cur = nm;
            }
            cur.putIfAbsent(parts[parts.length - 1], "‹" + parts[parts.length - 1] + "›");
        }
        return body;
    }

    private ConversationEngine.Effects effects(UUID orgId, UUID workflowId, List<String> allowedDomains, WorkflowDefinition def, boolean live, List<String> notes) {
        return new ConversationEngine.Effects() {
            @Override public NodeResult run(Node node, NodeType type, Map<String, Object> ctx, Map<String, Object> vars) {
                Map<String, Object> c = node.cfg();
                // 23 Dec (audit F6): read-only lookups can run for real; the answer is the system's actual one
                if (live && type.readOnly(c) && type != NodeType.PAYMENT_STATUS) {   // no real link exists in a simulation
                    try {
                        NodeResult r = handlers.simulateLookup(node, type, orgId, workflowId, ctx, vars);
                        notes.add("Checked your system for real (read-only): " + label(node, type) + ".");
                        return r;
                    } catch (com.exiwave.connect.engine.NodeFailure f) {
                        notes.add(label(node, type) + " — your system didn't answer: " + f.getMessage());
                        throw f;
                    }
                }
                return switch (type) {
                    case CONDITION -> {
                        boolean r = Conditions.evaluate(list(c.get("conditions")), String.valueOf(c.getOrDefault("match", "ALL")), ctx);
                        yield new NodeResult(r ? "true" : "false", Map.of("result", r));
                    }
                    case VALIDATE -> {
                        List<String> errors = Conditions.validate(list(c.get("rules")), ctx);
                        yield new NodeResult(errors.isEmpty() ? "valid" : "invalid", Map.of("valid", errors.isEmpty(), "errors", errors));
                    }
                    case TRANSFORM -> {
                        Map<String, Object> set = new LinkedHashMap<>();
                        // 24 Dec: same as the live engine, both shapes: {product: "X"} and the builder's [{key, value}] list
                        // (the list was ignored here, so Simulate chat showed empty values the real chat would fill).
                        NodeHandlers.pairs(c.get("set")).forEach((k, v) -> { Object val = Templates.resolve(v, ctx); set.put(k, val); vars.put(k, val); });
                        yield new NodeResult("out", set);
                    }
                    case SWITCH -> NodeHandlers.switchCase(c, ctx);
                    // The shop's order system is never contacted from the simulator: a sample answer shows the "found" path.
                    case ORDER_LOOKUP -> {
                        String order = String.valueOf(Templates.str(c.getOrDefault("orderNumber", "{{vars.orderNumber}}"), ctx));
                        yield new NodeResult("found", Map.of("found", true, "orderNumber", order, "status", "Shipped", "simulated", true,
                                "summary", "Order " + order + ": Shipped. (Sample answer — Simulate chat doesn't contact your order system.)"));
                    }
                    case ORDER_UPDATE -> new NodeResult("out", Map.of("recorded", false, "simulated", true, "note", "Not noted on the order in the simulator."));
                    case CALL_API -> new NodeResult("out", Map.of("status", 200, "simulated", true, "body", sampleBody(def, node.id()),
                            "note", "Simulate chat doesn't contact your system — ‹values› show where its answer goes."));
                    case PAYMENT_LINK -> {
                        Long paise = NodeHandlers.rupeesToPaise(Templates.str(c.get("amount"), ctx));
                        String amount = paise == null ? "‹amount›" : "₹" + new java.math.BigDecimal(paise).movePointLeft(2).stripTrailingZeros().toPlainString();
                        notes.add("Payment link preview — no link was created in Razorpay.");
                        yield new NodeResult("out", Map.of("id", "plink_sample", "url", "https://rzp.io/i/sample", "amount", amount, "status", "created", "simulated", true,
                                "description", Templates.interpolate(String.valueOf(c.getOrDefault("description", "")), ctx)));
                    }
                    case PAYMENT_STATUS -> new NodeResult("paid", Map.of("status", "paid", "simulated", true, "note", "Sample answer: paid."));
                    // 23 Dec (audit F6): messages are previewed, never sent
                    case SEND_EMAIL -> {
                        String to = Templates.str(c.get("to"), ctx), subject = Templates.interpolate(String.valueOf(c.getOrDefault("subject", "")), ctx);
                        notes.add("Email preview (not sent) — to " + to + ": “" + subject + "” " + clip(Templates.interpolate(String.valueOf(c.getOrDefault("body", "")), ctx)));
                        yield new NodeResult("out", Map.of("status", "SIMULATED", "simulated", true));
                    }
                    case SEND_SMS -> {
                        notes.add("SMS preview (not sent) — to " + Templates.str(c.get("to"), ctx) + ": " + clip(Templates.interpolate(String.valueOf(c.getOrDefault("message", "")), ctx)));
                        yield new NodeResult("out", Map.of("status", "SIMULATED", "simulated", true));
                    }
                    case SEND_NOTIFICATION -> {
                        notes.add("Notification preview (not sent): “" + Templates.interpolate(String.valueOf(c.getOrDefault("title", "")), ctx) + "”");
                        yield new NodeResult("out", Map.of("delivered", false, "simulated", true));
                    }
                    default -> new NodeResult("out", Map.of("simulated", true, "note", type.label() + " is not run in the simulator."));
                };
            }
            @Override public List<Map<String, Object>> catalog(String category, String type, int limit) { return catalog.published(orgId, category, type, limit); }
            @Override public Map<String, Object> catalogItem(String id) { return catalog.publishedItem(orgId, id); }
            @Override public Map<String, Object> handoff(Node node, String title, String priority, Map<String, Object> ctx) { return Map.of("taskId", "simulated", "title", title, "priority", priority); }
            @Override public String token() { byte[] b = new byte[9]; RANDOM.nextBytes(b); return "t_" + HexFormat.of().formatHex(b); }
            @Override public String link(String url) { return com.exiwave.connect.support.LinkPolicy.allowedOrNull(url, allowedDomains); }
        };
    }

    private static String label(Node n, NodeType t) { return n.label() == null || n.label().isBlank() ? t.label() : "“" + n.label() + "”"; }
    private static String clip(String s) { return s.length() > 160 ? s.substring(0, 158) + "…" : s; }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Object o) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (o instanceof List<?> l) for (Object x : l) if (x instanceof Map<?, ?> m) out.add((Map<String, Object>) m);
        return out;
    }

    private static List<String> strings(Object o) {
        List<String> out = new ArrayList<>();
        if (o instanceof List<?> l) {
            for (Object x : l) if (x != null) out.add(String.valueOf(x));
        } else if (o instanceof String s) {
            for (String p : s.split(",")) if (!p.isBlank()) out.add(p.trim());
        }
        return out;
    }
}
