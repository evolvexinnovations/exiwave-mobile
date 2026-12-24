package com.exiwave.connect.engine;

import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.integration.IntegrationGateway;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.workflow.Conditions;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.Templates;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.identity.UserRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Implements each node type's contract (see {@link NodeType}). Side-effecting nodes are idempotent per
 * (execution, node): a retried node never sends a second email/SMS/notification or opens a second task,
 * and outbound API calls carry {@code Idempotency-Key: <executionId>:<nodeId>}. In test runs (dry run)
 * side effects are simulated and recorded as such.
 */
@Component
public class NodeHandlers {
    public record NodeResult(String port, Object output) {}

    private static final Pattern EMAIL = Pattern.compile("[^@\\s]{1,64}@[^@\\s]{1,255}\\.[A-Za-z]{2,}");
    private static final Pattern PHONE = Pattern.compile("\\+?[0-9]{8,15}");
    private static final Pattern PLACEHOLDER = Pattern.compile("\\{\\{\\s*([A-Za-z0-9_.\\-\\[\\]]{1,200})\\s*}}");

    private final IntegrationGateway gateway;
    private final ConnectRepositories.Connectors connectors;
    private final ConnectRepositories.Notifications notifications;
    private final ConnectRepositories.Tasks tasks;
    private final ConnectRepositories.Requests requests;
    private final UserRepository users;
    private final Clock clock;
    private final com.exiwave.connect.alerts.AlertService alerts;

    private final com.exiwave.connect.orders.OrderSystems orders;
    private final org.springframework.context.ApplicationEventPublisher events;
    private final com.exiwave.connect.approval.ApprovalService approvals;

    /** Push type for workflow "Send notification" steps (also shows on the phone, e.g. a team reminder). */
    public static final String NOTIFY_PUSH = "connect.notify";

    public NodeHandlers(IntegrationGateway gateway, ConnectRepositories.Connectors connectors, ConnectRepositories.Notifications notifications,
                        ConnectRepositories.Tasks tasks, ConnectRepositories.Requests requests, UserRepository users, Clock clock,
                        com.exiwave.connect.alerts.AlertService alerts, @org.springframework.context.annotation.Lazy com.exiwave.connect.orders.OrderSystems orders,
                        org.springframework.context.ApplicationEventPublisher events, @org.springframework.context.annotation.Lazy com.exiwave.connect.approval.ApprovalService approvals) {
        this.approvals = approvals;
        this.events = events;
        this.orders = orders;
        this.alerts = alerts;
        this.gateway = gateway;
        this.connectors = connectors;
        this.notifications = notifications;
        this.tasks = tasks;
        this.requests = requests;
        this.users = users;
        this.clock = clock;
    }

    public NodeResult execute(Node node, NodeType type, ExecutionContext ctx) {
        Map<String, Object> vars = ctx.vars();
        Map<String, Object> c = node.cfg();
        return switch (type) {
            case TRIGGER_MANUAL, TRIGGER_API, TRIGGER_WEBHOOK, TRIGGER_SCHEDULE, TRIGGER_FORM -> new NodeResult("out", vars.get("input"));
            case CONDITION -> {
                boolean r = Conditions.evaluate(list(c.get("conditions")), String.valueOf(c.getOrDefault("match", "ALL")), vars);
                yield new NodeResult(r ? "true" : "false", Map.of("result", r));
            }
            case VALIDATE -> {
                List<String> errors = Conditions.validate(list(c.get("rules")), vars);
                yield new NodeResult(errors.isEmpty() ? "valid" : "invalid", Map.of("valid", errors.isEmpty(), "errors", errors));
            }
            case TRANSFORM -> {
                Map<String, Object> set = new LinkedHashMap<>();
                for (Map.Entry<String, Object> e : pairs(c.get("set")).entrySet()) {
                    if (!e.getKey().matches("[A-Za-z][A-Za-z0-9_]{0,40}")) throw new NodeFailure("INVALID_CONFIG", "Variable name '" + e.getKey() + "' is invalid.", false);
                    Object v = Templates.resolve(e.getValue(), vars);
                    set.put(e.getKey(), v);
                    ctx.userVars().put(e.getKey(), v);
                }
                yield new NodeResult("out", set);
            }
            case SEND_EMAIL -> email(node, ctx, vars);
            case SEND_SMS -> sms(node, ctx, vars);
            case SEND_NOTIFICATION -> inApp(node, ctx, vars);
            case CALL_API -> callApi(node, ctx, vars);
            case ORDER_LOOKUP -> orderLookup(node, ctx, vars);
            case ORDER_UPDATE -> orderUpdate(node, ctx, vars);
            case UPDATE_RECORD -> updateRecord(node, ctx, vars);
            case CREATE_REVIEW_TASK -> task(node, ctx, vars, TaskKind.REVIEW);
            case CREATE_SUPPORT_TICKET -> task(node, ctx, vars, TaskKind.SUPPORT_TICKET);
            case APPROVAL -> approvals.step(node, ctx, vars);
            case SEND_ALERT -> alerts.send(node, ctx, vars);
            case TRIGGER_GREETING, TRIGGER_KEYWORD, TRIGGER_MESSAGE, TRIGGER_MENU_SELECTION -> new NodeResult("out", vars.get("input"));
            case SWITCH -> switchCase(c, vars);
            case PAYMENT_LINK -> paymentLink(node, ctx, vars);
            case PAYMENT_STATUS -> paymentStatus(node, ctx, vars);
            // Wait and Do-at-the-same-time are run by ExecutionEngine itself; a test run doesn't wait
            case WAIT -> new NodeResult("out", Map.of("waited", false, "note", "Test run — didn't wait."));
            case PARALLEL -> new NodeResult("done", Map.of());
            // Chat steps only run inside a business conversation (ConversationEngine), never in the batch engine.
            case SEND_TEXT, SERVICE_MENU, BUTTON_MENU, PRODUCT_LIST, PRODUCT_DETAILS, CHECKOUT_LINK, USER_INPUT, CONFIRMATION, HANDOFF, END_CONVERSATION, FALLBACK, SEND_MEDIA ->
                    throw new NodeFailure("CONVERSATION_ONLY", "\"" + type.label() + "\" runs only in a business chat (use a conversation trigger).", false);
        };
    }

    // ---------------------------------------------------------------- messaging
    private NodeResult email(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Optional<ConnectNotification> prior = notifications.findByExecutionIdAndNodeId(ctx.executionId(), node.id());
        if (prior.isPresent() && prior.get().getStatus() != NotificationStatus.FAILED) return sent(prior.get());
        String to = Templates.str(node.cfg().get("to"), vars), subject = Templates.str(node.cfg().get("subject"), vars), body = Templates.str(node.cfg().get("body"), vars);
        if (to == null || !EMAIL.matcher(to.trim()).matches()) throw new NodeFailure("INVALID_RECIPIENT", "The email address '" + mask(to) + "' is not valid.", false);
        ConnectNotification n = prior.orElseGet(ConnectNotification::create).setOrgId(ctx.orgId()).setChannel(NotificationChannel.EMAIL).setRecipient(to.trim())
                .setSubject(cut(subject, 200)).setBody(cut(body == null ? "" : body, 2000)).setExecutionId(ctx.executionId()).setNodeId(node.id()).setCreatedAt(clock.instant());
        if (ctx.dryRun()) return persist(n.setStatus(NotificationStatus.SIMULATED).setDetail("Test run — not sent."));
        Connector conn = connector(node, ctx, true, "Email");
        n.setConnectorId(conn.getId());
        IntegrationGateway.CallResult r = conn.getType() == ConnectorType.SANDBOX || conn.getMode() == ConnectorMode.SANDBOX
                ? gateway.http(conn, "POST", "/email", Map.of(), Json.write(Map.of("to", to, "subject", Objects.toString(subject, ""))), ctx.executionId(), node.id(), "WORKFLOW", ctx.attempt())
                : gateway.sendEmail(conn, to.trim(), Objects.toString(subject, ""), Objects.toString(body, ""), ctx.executionId(), node.id());
        return deliver(n, r);
    }

    private NodeResult sms(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Optional<ConnectNotification> prior = notifications.findByExecutionIdAndNodeId(ctx.executionId(), node.id());
        if (prior.isPresent() && prior.get().getStatus() != NotificationStatus.FAILED) return sent(prior.get());
        String to = Templates.str(node.cfg().get("to"), vars), msg = Templates.str(node.cfg().get("message"), vars);
        String digits = to == null ? "" : to.replaceAll("[\\s()-]", "");
        if (!PHONE.matcher(digits).matches()) throw new NodeFailure("INVALID_RECIPIENT", "The phone number '" + mask(to) + "' is not valid.", false);
        ConnectNotification n = prior.orElseGet(ConnectNotification::create).setOrgId(ctx.orgId()).setChannel(NotificationChannel.SMS).setRecipient(digits)
                .setBody(cut(msg == null ? "" : msg, 2000)).setExecutionId(ctx.executionId()).setNodeId(node.id()).setCreatedAt(clock.instant());
        if (ctx.dryRun()) return persist(n.setStatus(NotificationStatus.SIMULATED).setDetail("Test run — not sent."));
        Connector conn = connector(node, ctx, true, "SMS");
        n.setConnectorId(conn.getId());
        Map<String, Object> cfg = Json.map(conn.getConfig());
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put(String.valueOf(cfg.getOrDefault("toField", "to")), digits);
        payload.put(String.valueOf(cfg.getOrDefault("messageField", "message")), Objects.toString(msg, ""));
        IntegrationGateway.CallResult r = gateway.http(conn, "POST", "", Map.of("Idempotency-Key", ctx.executionId() + ":" + node.id()), Json.write(payload),
                ctx.executionId(), node.id(), "WORKFLOW", ctx.attempt());
        return deliver(n, r);
    }

    private NodeResult inApp(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Optional<ConnectNotification> prior = notifications.findByExecutionIdAndNodeId(ctx.executionId(), node.id());
        if (prior.isPresent()) return sent(prior.get());
        String recipient = Templates.str(node.cfg().get("recipient"), vars);
        if ((recipient == null || recipient.isBlank()) && ctx.dryRun()) recipient = "(test run — no recipient)";
        if (recipient == null || recipient.isBlank()) throw new NodeFailure("INVALID_RECIPIENT", "The notification has no recipient.", false);
        UUID userId = null;
        try {
            UUID id = UUID.fromString(recipient.trim());
            if (users.existsById(id)) userId = id;
        } catch (IllegalArgumentException ignored) {
            // not a user id: stored for the record only
        }
        ConnectNotification n = ConnectNotification.create().setOrgId(ctx.orgId()).setChannel(NotificationChannel.IN_APP).setRecipient(cut(recipient.trim(), 200))
                .setRecipientUserId(ctx.dryRun() ? null : userId).setSubject(cut(Templates.str(node.cfg().get("title"), vars), 200))
                .setBody(cut(Objects.toString(Templates.str(node.cfg().get("message"), vars), ""), 2000)).setExecutionId(ctx.executionId()).setNodeId(node.id())
                .setCreatedAt(clock.instant());
        if (ctx.dryRun()) n.setStatus(NotificationStatus.SIMULATED).setDetail("Test run — not delivered.");
        else if (userId == null) n.setStatus(NotificationStatus.FAILED).setDetail("Recipient is not an ExiWave user.");
        else n.setStatus(NotificationStatus.SENT).setDetail("Delivered to the recipient's ExiWave inbox.");
        persist(n);
        if (n.getStatus() == NotificationStatus.SENT && userId != null) {
            // also ring the person's phone, so a "remind my team at 9 am" workflow actually reaches them
            Map<String, String> data = new LinkedHashMap<>();
            data.put("title", Objects.toString(n.getSubject(), ""));
            data.put("message", cut(Objects.toString(n.getBody(), ""), 160));
            data.put("orgId", String.valueOf(ctx.orgId()));
            data.put("notificationId", String.valueOf(n.getId()));
            events.publishEvent(new com.exiwave.common.events.DomainEvents.PushRequested(userId, null, NOTIFY_PUSH,
                    "cnotify:" + n.getId(), data, false, false));
        }
        if (n.getStatus() == NotificationStatus.FAILED) throw new NodeFailure("RECIPIENT_NOT_FOUND", "The recipient is not an ExiWave user.", false, Map.of("notificationId", n.getId()));
        return sent(n);
    }

    private NodeResult deliver(ConnectNotification n, IntegrationGateway.CallResult r) {
        n.setStatus(r.simulated() && r.ok() ? NotificationStatus.SIMULATED : (r.ok() ? NotificationStatus.SENT : NotificationStatus.FAILED))
                .setDetail(r.ok() ? (r.simulated() ? "Sandbox connector — simulated, not delivered." : "Accepted by the provider.") : cut(r.error(), 300));
        persist(n);
        if (!r.ok()) throw new NodeFailure("DELIVERY_FAILED", Objects.toString(r.error(), "Delivery failed."), r.retryable(), Map.of("notificationId", n.getId()));
        return sent(n);
    }

    private NodeResult persist(ConnectNotification n) {
        try {
            notifications.save(n);
        } catch (DataIntegrityViolationException e) {
            // another attempt already recorded this node's message
        }
        return sent(n);
    }

    /** SWITCH: first case whose value equals (case-insensitive, trimmed) the resolved value; otherwise 'default'. */
    public static NodeResult switchCase(Map<String, Object> c, Map<String, Object> vars) {
        String value = Templates.str(c.get("value"), vars);
        String v = value == null ? "" : value.trim();
        for (Map<String, Object> opt : list(c.get("cases"))) {
            Object match = opt.get("label");
            String m = match == null ? "" : String.valueOf(Templates.resolve(match, vars)).trim();
            if (!m.isEmpty() && m.equalsIgnoreCase(v)) return new NodeResult(String.valueOf(opt.get("id")), Map.of("value", v, "matched", String.valueOf(opt.get("id"))));
        }
        return new NodeResult("default", Map.of("value", v, "matched", "default"));
    }

    private static NodeResult sent(ConnectNotification n) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("notificationId", n.getId().toString());
        out.put("status", n.getStatus().name());
        out.put("channel", n.getChannel().name());
        out.put("recipient", n.getChannel() == NotificationChannel.IN_APP ? n.getRecipient() : mask(n.getRecipient()));
        out.put("delivered", n.getStatus() == NotificationStatus.SENT);
        return new NodeResult("out", out);
    }

    // ---------------------------------------------------------------- integrations
    private NodeResult callApi(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Connector conn = connector(node, ctx, true, "API");
        String method = String.valueOf(node.cfg().getOrDefault("method", "GET")).toUpperCase(Locale.ROOT);
        String path = encodePath(Objects.toString(node.cfg().get("path"), ""), vars);
        Map<String, String> headers = new LinkedHashMap<>();
        pairs(node.cfg().get("headers")).forEach((k, v) -> headers.put(k, Objects.toString(Templates.str(v, vars), "")));
        headers.put("Idempotency-Key", ctx.executionId() + ":" + node.id());
        String body = null;
        Object rawBody = node.cfg().get("body");
        if (rawBody != null && !String.valueOf(rawBody).isBlank() && !method.equals("GET")) {
            Object template = rawBody instanceof String s ? Json.any(s) : rawBody;
            if (template instanceof String) throw new NodeFailure("INVALID_CONFIG", "The request body must be valid JSON.", false);
            body = Json.write(Templates.resolve(template, vars));
        }
        boolean sandbox = conn.getType() == ConnectorType.SANDBOX || conn.getMode() == ConnectorMode.SANDBOX;
        if (ctx.dryRun() && !sandbox) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("simulated", true);
            out.put("method", method);
            out.put("path", path);
            out.put("note", "Test run — the live system was not called.");
            return new NodeResult("out", out);
        }
        IntegrationGateway.CallResult r = gateway.http(conn, method, path, headers, body, ctx.executionId(), node.id(), "WORKFLOW", ctx.attempt());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", r.status());
        out.put("body", r.body());
        if (r.simulated()) out.put("simulated", true);
        out.put("durationMs", r.durationMs());
        if (!r.ok()) throw new NodeFailure(code(r.outcome()), Objects.toString(r.error(), "The API call failed."), r.retryable(), out);
        return new NodeResult("out", out);
    }

    /**
     * 23 Dec (workflow audit F6): Simulate chat may run a read-only lookup for real — a GET Call API or an order lookup —
     * so the owner sees their system's real answer before going live. Nothing is written; staff see the order as the
     * order-system test does (no customer phone check, there is no customer).
     */
    public NodeResult simulateLookup(Node node, NodeType type, UUID orgId, UUID workflowId, Map<String, Object> chatContext, Map<String, Object> chatVars) {
        if (!type.readOnly(node.cfg())) throw new IllegalArgumentException(type + " writes to a system");
        WorkflowExecution sim = WorkflowExecution.create().setOrgId(orgId).setWorkflowId(workflowId).setTestRun(false);
        ExecutionContext ctx = ExecutionContext.conversation(sim, "Simulate chat", chatContext, chatVars, clock.instant().plusSeconds(30));
        if (type == NodeType.CALL_API) {
            NodeResult r = callApi(node, ctx, ctx.vars());
            Map<String, Object> out = new LinkedHashMap<>(r.output() instanceof Map<?, ?> m ? castMap(m) : Map.of());
            out.put("live", true);
            return new NodeResult(r.port(), out);
        }
        Connector conn = connector(node, ctx, true, "order system");
        String order = Objects.toString(Templates.str(node.cfg().getOrDefault("orderNumber", "{{vars.orderNumber}}"), ctx.vars()), "");
        com.exiwave.connect.orders.OrderSystems.Lookup l = orders.lookup(conn, order, null, node.id(), false);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("found", l.found()); out.put("orderNumber", l.orderNumber()); out.put("live", true);
        if (l.status() != null) out.put("status", l.status());
        if (l.trackingUrl() != null) out.put("trackingUrl", l.trackingUrl());
        if (l.eta() != null) out.put("eta", l.eta());
        if (l.summary() != null) out.put("summary", l.summary());
        if (l.error() != null) { out.put("error", l.error()); return new NodeResult("error", out); }
        return new NodeResult(l.found() ? "found" : "not_found", out);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Map<?, ?> m) { return (Map<String, Object>) m; }

    // ---------------------------------------------------------------- payments (23 Dec, workflow audit F7)

    /** "₹1,299.50" / "1299.5" / "499" → paise; null when it isn't an amount. */
    public static Long rupeesToPaise(String raw) {
        if (raw == null) return null;
        String s = raw.replace("₹", "").replace("Rs.", "").replace("Rs", "").replace("INR", "").replace(",", "").trim();
        if (!s.matches("\\d{1,9}(\\.\\d{1,2})?")) return null;
        return new java.math.BigDecimal(s).movePointRight(2).longValueExact();
    }

    /**
     * Creates a Razorpay payment link in the business's own account (POST /payment_links on the connector, whose base is
     * https://api.razorpay.com/v1 with the key id and secret). ExiWave never handles the money. The customer's phone is not
     * sent (Razorpay asks on its page).
     */
    private NodeResult paymentLink(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Connector conn = connector(node, ctx, true, "Razorpay");
        Long paise = rupeesToPaise(Templates.str(node.cfg().get("amount"), vars));
        if (paise == null || paise < 100) throw new NodeFailure("INVALID_AMOUNT", "The amount must be at least ₹1.", false);
        if (paise > 1_000_000_00L) throw new NodeFailure("INVALID_AMOUNT", "The amount is above ₹10,00,000.", false);
        String description = cut(Objects.toString(Templates.str(node.cfg().get("description"), vars), "Payment"), 2048);
        int hours = 24;
        try { Object h = node.cfg().get("expiresInHours"); if (h != null && !String.valueOf(h).isBlank()) hours = Math.max(1, Math.min(720, Integer.parseInt(String.valueOf(h).trim()))); } catch (NumberFormatException ignored) { }
        String amount = "₹" + new java.math.BigDecimal(paise).movePointLeft(2).stripTrailingZeros().toPlainString();
        boolean sandbox = conn.getType() == ConnectorType.SANDBOX || conn.getMode() == ConnectorMode.SANDBOX;
        if (ctx.dryRun() && !sandbox) return new NodeResult("out", Map.of("id", "plink_test", "url", "https://rzp.io/i/test", "amount", amount, "status", "created", "simulated", true));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("amount", paise);
        body.put("currency", "INR");
        body.put("description", description);
        // one link per run and step: a retry of the same step can't create a second link
        body.put("reference_id", cut(ctx.executionId().toString().replace("-", "") + node.id().hashCode(), 40));
        body.put("expire_by", clock.instant().plus(java.time.Duration.ofHours(hours)).getEpochSecond());
        body.put("notify", Map.of("sms", false, "email", false));
        Object cust = vars.get("customer");
        if (cust instanceof Map<?, ?> m && m.get("name") != null) body.put("customer", Map.of("name", cut(String.valueOf(m.get("name")), 80)));
        IntegrationGateway.CallResult r = gateway.http(conn, "POST", "/payment_links", Map.of("Content-Type", "application/json"), Json.write(body), ctx.executionId(), node.id(), "WORKFLOW", ctx.attempt());
        if (!r.ok()) throw new NodeFailure(code(r.outcome()), "Razorpay didn't create the link: " + Objects.toString(razorpayError(r.body()), Objects.toString(r.error(), "error")), false);
        Map<?, ?> res = r.body() instanceof Map<?, ?> m ? m : Map.of();
        String url = Objects.toString(res.get("short_url"), "");
        if (!url.startsWith("https://")) throw new NodeFailure("BAD_RESPONSE", "Razorpay's answer had no payment link.", false);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", Objects.toString(res.get("id"), ""));
        out.put("url", url);
        out.put("amount", amount);
        out.put("status", Objects.toString(res.get("status"), "created"));
        out.put("description", description);
        return new NodeResult("out", out);
    }

    /** Asks Razorpay whether a payment link was paid (GET /payment_links/{id}). */
    private NodeResult paymentStatus(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Connector conn = connector(node, ctx, true, "Razorpay");
        String id = Objects.toString(Templates.str(node.cfg().get("linkId"), vars), "").trim();
        if (!id.matches("plink_[A-Za-z0-9]{1,40}")) throw new NodeFailure("INVALID_CONFIG", "The payment link id is missing or invalid.", false);
        boolean sandbox = conn.getType() == ConnectorType.SANDBOX || conn.getMode() == ConnectorMode.SANDBOX;
        if (ctx.dryRun() && !sandbox) return new NodeResult("paid", Map.of("status", "paid", "simulated", true));
        IntegrationGateway.CallResult r = gateway.http(conn, "GET", "/payment_links/" + id, Map.of(), null, ctx.executionId(), node.id(), "WORKFLOW", ctx.attempt());
        if (!r.ok()) throw new NodeFailure(code(r.outcome()), "Razorpay couldn't be asked: " + Objects.toString(razorpayError(r.body()), Objects.toString(r.error(), "error")), r.retryable());
        Map<?, ?> res = r.body() instanceof Map<?, ?> m ? m : Map.of();
        String status = Objects.toString(res.get("status"), "");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", status);
        if (res.get("amount_paid") instanceof Number n) out.put("amountPaid", "₹" + new java.math.BigDecimal(n.longValue()).movePointLeft(2).stripTrailingZeros().toPlainString());
        return new NodeResult(switch (status) { case "paid" -> "paid"; case "created", "partially_paid" -> "pending"; default -> "not_paid"; }, out);
    }

    private static String razorpayError(Object body) {
        return body instanceof Map<?, ?> m && m.get("error") instanceof Map<?, ?> e && e.get("description") != null ? String.valueOf(e.get("description")) : null;
    }

    // ---------------------------------------------------------------- order systems

    private NodeResult orderLookup(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Connector conn = connector(node, ctx, true, "order system");
        String order = Objects.toString(Templates.str(node.cfg().getOrDefault("orderNumber", "{{vars.orderNumber}}"), vars), "");
        if (ctx.dryRun()) {   // simulator / test run: the shop's system is never contacted
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("found", true); out.put("orderNumber", order); out.put("status", "Shipped"); out.put("simulated", true);
            out.put("summary", "Order " + order + ": Shipped. (Sample answer — Simulate chat doesn't contact your order system.)");
            return new NodeResult("found", out);
        }
        com.exiwave.connect.orders.OrderSystems.Lookup l = orders.lookupFor(conn, order, customerId(vars), ctx.executionId(), node.id());
        if (l.notTheirs()) {   // the order is on another phone number: a person checks, nothing is shown
            return new NodeResult("error", Map.of("found", false, "orderNumber", l.orderNumber(), "privacy", true,
                    "error", "This order was placed with a different phone number."));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("found", l.found()); out.put("orderNumber", l.orderNumber());
        if (l.status() != null) out.put("status", l.status());
        if (l.trackingUrl() != null) out.put("trackingUrl", l.trackingUrl());
        if (l.trackingNumber() != null) out.put("trackingNumber", l.trackingNumber());
        if (l.eta() != null) out.put("eta", l.eta());
        if (l.summary() != null) out.put("summary", l.summary());
        if (l.error() != null) { out.put("error", l.error()); return new NodeResult("error", out); }
        return new NodeResult(l.found() ? "found" : "not_found", out);
    }

    private NodeResult orderUpdate(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        Connector conn = connector(node, ctx, true, "order system");
        String order = Objects.toString(Templates.str(node.cfg().getOrDefault("orderNumber", "{{vars.orderNumber}}"), vars), "");
        String kind = Objects.toString(node.cfg().getOrDefault("kind", "RETURN"));
        String reason = Objects.toString(Templates.str(node.cfg().get("reason"), vars), "");
        if (ctx.dryRun()) return new NodeResult("out", Map.of("recorded", false, "simulated", true));
        com.exiwave.connect.orders.OrderSystems.Recorded r = orders.recordFor(conn, order, kind, reason, customerId(vars), ctx.executionId(), node.id());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("recorded", r.recorded());
        if (r.where() != null) out.put("where", r.where());
        return new NodeResult("out", out);
    }

    /** The chatting customer (business chats put {@code customer.userId} in the context); null outside a chat. */
    private static UUID customerId(Map<String, Object> vars) {
        Object c = vars.get("customer");
        if (!(c instanceof Map<?, ?> m) || m.get("userId") == null) return null;
        try { return UUID.fromString(String.valueOf(m.get("userId"))); } catch (IllegalArgumentException e) { return null; }
    }

    private static String code(String outcome) {
        return switch (outcome) {
            case "TIMEOUT" -> "API_TIMEOUT";
            case "BLOCKED" -> "DESTINATION_BLOCKED";
            case "HTTP_ERROR" -> "API_ERROR";
            default -> "API_UNAVAILABLE";
        };
    }

    /** Placeholder values are URL-encoded so input data can never change the path structure (no ../ traversal). */
    static String encodePath(String template, Map<String, Object> vars) {
        Matcher m = PLACEHOLDER.matcher(template);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            Object v = Templates.lookup(vars, m.group(1));
            String s = v == null ? "" : (v instanceof String str ? str : Json.write(v).replace("\"", ""));
            m.appendReplacement(sb, Matcher.quoteReplacement(URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20")));
        }
        m.appendTail(sb);
        return sb.toString();
    }

    private Connector connector(Node node, ExecutionContext ctx, boolean required, String what) {
        Object id = node.cfg().get("connectorId");
        if (id == null || String.valueOf(id).isBlank()) {
            if (required) throw new NodeFailure("NOT_CONFIGURED", "No " + what + " connector is configured for this step.", false);
            return null;
        }
        try {
            return connectors.findByIdAndOrgId(UUID.fromString(String.valueOf(id)), ctx.orgId())
                    .orElseThrow(() -> new NodeFailure("NOT_CONFIGURED", "The " + what + " connector no longer exists.", false));
        } catch (IllegalArgumentException e) {
            throw new NodeFailure("NOT_CONFIGURED", "The " + what + " connector id is invalid.", false);
        }
    }

    // ---------------------------------------------------------------- records + tasks
    private NodeResult updateRecord(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        ServiceRequest r = ctx.request();
        if (r == null && ctx.dryRun()) return new NodeResult("out", Map.of("simulated", true, "status", String.valueOf(node.cfg().get("status")), "note", "Test run — no service request."));
        if (r == null) throw new NodeFailure("NO_RECORD", "This execution was not started by a service request.", false);
        RequestStatus status;
        try {
            status = RequestStatus.valueOf(String.valueOf(node.cfg().get("status")));
        } catch (IllegalArgumentException e) {
            throw new NodeFailure("INVALID_CONFIG", "Unknown record status.", false);
        }
        String note = cut(Templates.str(node.cfg().get("note"), vars), 300);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("requestId", r.getId().toString());
        out.put("reference", r.getReference());
        out.put("status", status.name());
        if (ctx.dryRun()) { out.put("simulated", true); return new NodeResult("out", out); }
        ServiceRequest fresh = requests.findByIdAndOrgId(r.getId(), ctx.orgId()).orElseThrow(() -> new NodeFailure("NO_RECORD", "The service request no longer exists.", false));
        fresh.setStatus(status).setStatusNote(note).setUpdatedAt(clock.instant());
        requests.save(fresh);
        ctx.request(fresh);
        return new NodeResult("out", out);
    }

    private NodeResult task(Node node, ExecutionContext ctx, Map<String, Object> vars, TaskKind kind) {
        Optional<ConnectTask> prior = tasks.findByExecutionIdAndNodeId(ctx.executionId(), node.id());
        if (prior.isPresent()) return new NodeResult("out", Map.of("taskId", prior.get().getId().toString(), "kind", kind.name()));
        String title = cut(Templates.str(node.cfg().get("title"), vars), 200);
        if (title == null || title.isBlank()) throw new NodeFailure("INVALID_CONFIG", "The task needs a title.", false);
        if (ctx.dryRun()) return new NodeResult("out", Map.of("simulated", true, "kind", kind.name(), "title", title));
        Instant now = clock.instant();
        String priority = String.valueOf(node.cfg().getOrDefault("priority", "NORMAL"));
        ConnectTask t = ConnectTask.create().setOrgId(ctx.orgId()).setKind(kind).setTitle(title)
                .setDetails(Objects.toString(cut(Templates.str(node.cfg().get("details"), vars), 2000), "")).setPriority(List.of("LOW", "NORMAL", "HIGH").contains(priority) ? priority : "NORMAL")
                .setStatus(TaskStatus.OPEN).setExecutionId(ctx.executionId()).setNodeId(node.id()).setRequestId(ctx.request() == null ? null : ctx.request().getId())
                .setCreatedAt(now).setUpdatedAt(now);
        try {
            tasks.save(t);
        } catch (DataIntegrityViolationException e) {
            t = tasks.findByExecutionIdAndNodeId(ctx.executionId(), node.id()).orElseThrow(() -> e);
        }
        return new NodeResult("out", Map.of("taskId", t.getId().toString(), "kind", kind.name()));
    }

    // ---------------------------------------------------------------- helpers
    @SuppressWarnings("unchecked")
    static List<Map<String, Object>> list(Object o) {
        if (!(o instanceof List<?> l)) return List.of();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object x : l) if (x instanceof Map<?, ?> m) out.add((Map<String, Object>) m);
        return out;
    }

    /** KEYVALUE config: either an object {k: v} or a list of {key, value}. */
    public static Map<String, Object> pairs(Object o) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (o instanceof Map<?, ?> m) m.forEach((k, v) -> out.put(String.valueOf(k), v));
        else if (o instanceof List<?> l) for (Object x : l) if (x instanceof Map<?, ?> m && m.get("key") != null && !String.valueOf(m.get("key")).isBlank())
            out.put(String.valueOf(m.get("key")).trim(), m.get("value"));
        return out;
    }

    static String cut(String s, int max) {
        return s == null ? null : (s.length() > max ? s.substring(0, max) : s);
    }

    static String mask(String s) {
        if (s == null) return "";
        if (s.contains("@")) { int at = s.indexOf('@'); return (at > 1 ? s.charAt(0) + "***" : "***") + s.substring(at); }
        return s.length() > 4 ? "••••" + s.substring(s.length() - 4) : "••••";
    }
}
