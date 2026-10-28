package com.exiwave.connect.workflow;

import java.util.List;
import java.util.Optional;

/**
 * The node catalogue and each node's execution contract: its inputs (config fields), output ports,
 * what it produces and how it fails. Served to the editor via {@code GET /api/v1/connect/node-types}.
 */
public enum NodeType {
    // ---- triggers (exactly one per workflow; its output is the execution input)
    TRIGGER_MANUAL(Kind.TRIGGER, "Manual Trigger", "Started from the console (Run / Test).", List.of(),
            List.of(F.json("sampleInput", "Sample test input", false, "JSON object used by Test when no input is given.")),
            "The execution input object.", "Never fails."),
    TRIGGER_API(Kind.TRIGGER, "API Request", "Started by POST /api/v1/public/connect/workflows/{id}/runs with an organization API key (X-ExiWave-Key).", List.of(),
            List.of(), "The JSON request body.", "Requests without a valid, active key are rejected (401) before an execution exists."),
    TRIGGER_WEBHOOK(Kind.TRIGGER, "Webhook", "Started by POST /api/v1/public/connect/hooks/{token}; body signed with HMAC-SHA256 (X-ExiWave-Signature: sha256=<hex>).", List.of(),
            List.of(), "The JSON request body.", "Unsigned or wrongly signed requests are rejected (401)."),
    TRIGGER_SCHEDULE(Kind.TRIGGER, "Schedule", "Runs every N minutes while the workflow is published.", List.of(),
            List.of(F.number("intervalMinutes", "Every (minutes)", true, "5 – 10080")), "{ scheduledAt }.", "Never fails."),
    TRIGGER_FORM(Kind.TRIGGER, "Form Submission", "Runs when a citizen submits the linked service's form.", List.of(),
            List.of(F.service("serviceId", "Service", true)), "The submitted form fields; {{request.*}} holds the application record.", "Never fails."),

    // ---- actions
    SEND_EMAIL(Kind.ACTION, "Send Email", "Sends an email through an SMTP / email connector.", List.of("out", "error"),
            List.of(F.connector("connectorId", "Email connector", false, "SMTP_EMAIL,SANDBOX"), F.text("to", "To", true), F.text("subject", "Subject", true), F.area("body", "Body", true)),
            "{ notificationId, status: SENT|SIMULATED }.", "Fails when no connector is configured or delivery fails; one send per execution+node (retries never double-send)."),
    SEND_SMS(Kind.ACTION, "Send SMS", "Sends an SMS through an SMS gateway connector.", List.of("out", "error"),
            List.of(F.connector("connectorId", "SMS connector", false, "SMS_GATEWAY,SANDBOX"), F.text("to", "To (E.164)", true), F.area("message", "Message", true)),
            "{ notificationId, status }.", "Fails when no connector is configured or the gateway rejects the message."),
    SEND_NOTIFICATION(Kind.ACTION, "Send Notification", "In-app notification to an ExiWave user (e.g. the applicant).", List.of("out", "error"),
            List.of(F.text("recipient", "Recipient user id", true, "Usually {{request.applicantId}}"), F.text("title", "Title", true), F.area("message", "Message", true)),
            "{ notificationId, delivered }.", "Fails if the recipient is empty."),
    CALL_API(Kind.ACTION, "Call API", "Calls an HTTP API through a registered connector (SSRF-guarded).", List.of("out", "error"),
            List.of(F.connector("connectorId", "Connector", true, "HTTP_API,SANDBOX"), F.select("method", "Method", true, List.of("GET", "POST", "PUT", "PATCH", "DELETE")),
                    F.text("path", "Path", false, "Appended to the connector base URL, e.g. /applications/{{input.id}}"), F.keyValue("headers", "Headers"), F.area("body", "JSON body", false)),
            "{ status, body }.", "Fails on network errors, timeouts and non-2xx answers (429/5xx/timeouts are retried per the retry policy)."),
    UPDATE_RECORD(Kind.ACTION, "Update Service Record", "Updates the status of the service request that started this execution.", List.of("out", "error"),
            List.of(F.select("status", "New status", true, List.of("IN_REVIEW", "APPROVED", "REJECTED", "COMPLETED", "FAILED")), F.text("note", "Note", false)),
            "{ requestId, reference, status }.", "Fails when the execution has no service request."),
    CREATE_REVIEW_TASK(Kind.ACTION, "Create Review Task", "Creates a manual review task for operators.", List.of("out", "error"),
            List.of(F.text("title", "Title", true), F.area("details", "Details", false), F.select("priority", "Priority", false, List.of("LOW", "NORMAL", "HIGH"))),
            "{ taskId }.", "Idempotent per execution+node."),
    CREATE_SUPPORT_TICKET(Kind.ACTION, "Create Support Ticket", "Opens a support ticket for manual follow-up.", List.of("out", "error"),
            List.of(F.text("title", "Title", true), F.area("details", "Details", false), F.select("priority", "Priority", false, List.of("LOW", "NORMAL", "HIGH"))),
            "{ taskId }.", "Idempotent per execution+node."),

    // ---- logic
    CONDITION(Kind.LOGIC, "Condition", "Routes to the true or false branch.", List.of("true", "false"),
            List.of(F.conditions("conditions", "Conditions"), F.select("match", "Match", false, List.of("ALL", "ANY"))),
            "{ result }.", "A missing field compares as empty; never throws."),
    VALIDATE(Kind.LOGIC, "Validate Data", "Checks required fields and patterns; routes to valid / invalid.", List.of("valid", "invalid"),
            List.of(F.rules("rules", "Rules")), "{ valid, errors[] }.", "Never throws; invalid data takes the invalid branch."),
    TRANSFORM(Kind.LOGIC, "Transform / Enrich", "Sets variables ({{vars.name}}) from templates.", List.of("out"),
            List.of(F.keyValue("set", "Set variables")), "The variables that were set.", "Never throws; unresolved placeholders become empty.");

    public enum Kind { TRIGGER, ACTION, LOGIC }

    private final Kind kind;
    private final String label;
    private final String description;
    private final List<String> ports;
    private final List<F> fields;
    private final String output;
    private final String failure;

    NodeType(Kind kind, String label, String description, List<String> ports, List<F> fields, String output, String failure) {
        this.kind = kind;
        this.label = label;
        this.description = description;
        this.ports = kind == Kind.TRIGGER ? List.of("out") : ports;
        this.fields = fields;
        this.output = output;
        this.failure = failure;
    }

    public Kind kind() { return kind; }
    public String label() { return label; }
    public String description() { return description; }
    public List<String> ports() { return ports; }
    public List<F> fields() { return fields; }
    public String output() { return output; }
    public String failure() { return failure; }
    public boolean isTrigger() { return kind == Kind.TRIGGER; }
    /** Nodes with external side effects: simulated in test runs, never re-sent on node retry. */
    public boolean sideEffect() {
        return this == SEND_EMAIL || this == SEND_SMS || this == SEND_NOTIFICATION || this == CALL_API || this == UPDATE_RECORD
                || this == CREATE_REVIEW_TASK || this == CREATE_SUPPORT_TICKET;
    }

    public static Optional<NodeType> parse(String s) {
        if (s == null) return Optional.empty();
        try {
            return Optional.of(valueOf(s));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    /** Config field descriptor (rendered by the editor's property panel). */
    public record F(String name, String label, String kind, boolean required, List<String> options, String help) {
        static F text(String n, String l, boolean r) { return new F(n, l, "TEXT", r, null, null); }
        static F text(String n, String l, boolean r, String help) { return new F(n, l, "TEXT", r, null, help); }
        static F area(String n, String l, boolean r) { return new F(n, l, "TEXTAREA", r, null, null); }
        static F number(String n, String l, boolean r, String help) { return new F(n, l, "NUMBER", r, null, help); }
        static F json(String n, String l, boolean r, String help) { return new F(n, l, "JSON", r, null, help); }
        static F select(String n, String l, boolean r, List<String> opts) { return new F(n, l, "SELECT", r, opts, null); }
        static F connector(String n, String l, boolean r, String types) { return new F(n, l, "CONNECTOR", r, List.of(types.split(",")), null); }
        static F service(String n, String l, boolean r) { return new F(n, l, "SERVICE", r, null, null); }
        static F keyValue(String n, String l) { return new F(n, l, "KEYVALUE", false, null, null); }
        static F conditions(String n, String l) { return new F(n, l, "CONDITIONS", true, List.of("EQ", "NEQ", "GT", "GTE", "LT", "LTE", "CONTAINS", "EXISTS", "NOT_EXISTS"), null); }
        static F rules(String n, String l) { return new F(n, l, "RULES", true, null, null); }
    }
}
