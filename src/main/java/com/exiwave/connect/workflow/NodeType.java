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
    TRIGGER_API(Kind.TRIGGER, "API Request", "Started by your own software (your developer uses an API key from Systems & APIs; the exact address is under Configuration).", List.of(),
            List.of(), "The JSON request body.", "Requests without a valid, active key are rejected (401) before an execution exists."),
    TRIGGER_WEBHOOK(Kind.TRIGGER, "Webhook", "Started when another app sends ExiWave a message (a webhook) — e.g. a new payment or a new booking. Copy its secret address from Configuration into that app.", List.of(),
            List.of(), "The JSON request body.", "Unsigned or wrongly signed requests are rejected (401)."),
    TRIGGER_SCHEDULE(Kind.TRIGGER, "Schedule", "Runs at a set time on chosen days (e.g. every day at 9:00, India time), or every N minutes, while the workflow is published.", List.of(),
            List.of(F.text("time", "At (time)", false, "e.g. 09:00 or 18:30 — India time"),
                    F.list("days", "On days", false, "MON, TUE, WED, THU, FRI, SAT, SUN — leave empty for every day"),
                    F.number("intervalMinutes", "Or every (minutes)", false, "5 – 10080; leave empty when you set a time")),
            "{ scheduledAt }.", "Never fails."),
    TRIGGER_FORM(Kind.TRIGGER, "Form Submission", "Runs when a citizen submits the linked service's form.", List.of(),
            List.of(F.service("serviceId", "Service", true)), "The submitted form fields; {{request.*}} holds the application record.", "Never fails."),

    // ---- conversation triggers: a customer messages one of the organization's business accounts in ExiWave
    TRIGGER_GREETING(Kind.TRIGGER, "Greeting Received", "Starts when a customer greets your business account (the whole message is a greeting, e.g. \"Hi\" or \"Hello there\").", List.of(),
            List.of(F.business("businessAccountId", "Business account", true),
                    F.list("greetings", "Greeting words", false, "Default: hi, hello, hey, hii, hai, namaste, vanakkam, start. Case and spacing are ignored."),
                    F.bool("entry", "Main menu of this business", false, "Also runs for 'menu' / '0' and when a customer taps Main menu.")),
            "{ text, customer: { userId, name } }.", "Never fails."),
    TRIGGER_KEYWORD(Kind.TRIGGER, "Keyword Match", "Starts when a customer's message matches one of your keywords (e.g. \"track\", \"offers\").", List.of(),
            List.of(F.business("businessAccountId", "Business account", true), F.list("keywords", "Keywords", true, "Up to 20 words or phrases."),
                    F.select("match", "Match", false, List.of("WHOLE_WORD", "EXACT", "STARTS_WITH"))),
            "{ text, keyword, customer }.", "Never fails."),
    TRIGGER_MESSAGE(Kind.TRIGGER, "Any Message", "Catch-all: runs for customer messages no other conversation trigger matched — your fallback flow.", List.of(),
            List.of(F.business("businessAccountId", "Business account", true)), "{ text, customer }.", "Never fails."),
    TRIGGER_MENU_SELECTION(Kind.TRIGGER, "Catalog Selection", "Starts when a customer picks a catalog item whose action is \"Start a workflow\" pointing to this workflow.", List.of(),
            List.of(F.business("businessAccountId", "Business account", true)), "{ item: { id, name, externalId, … }, customer }.", "Never fails."),

    // ---- conversation steps: messages in the business chat (they need a conversation trigger)
    SEND_TEXT(Kind.CONVERSATION, "Text Message", "Sends a message to the customer: a welcome, information or a summary. Supports {{placeholders}}.", List.of("out"),
            List.of(F.area("text", "Message", true)), "{ text }.", "Never fails; an empty message after placeholders is skipped."),
    SERVICE_MENU(Kind.CONVERSATION, "Service Menu", "Shows a list of up to 10 options and waits for the customer's choice. Each option is a branch; 'Other' is taken after 2 unrecognised replies.", List.of("other"),
            List.of(F.area("title", "Menu text", true), F.options("options", "Options", true, 10, "Each option becomes a branch. The customer can tap it, type its number or its name.")),
            "{ choice: { id, label } }.", "Waits for the customer; an expired menu is shown again."),
    BUTTON_MENU(Kind.CONVERSATION, "Buttons", "A message with up to 3 quick-reply buttons; waits for a tap. Each button is a branch.", List.of("other"),
            List.of(F.area("text", "Message", true), F.options("buttons", "Buttons", true, 3, "Short labels (max 24 characters).")),
            "{ choice: { id, label } }.", "Waits for the customer."),
    PRODUCT_LIST(Kind.CONVERSATION, "Product List", "Shows up to 10 published catalog items as cards and waits for the customer to pick one; the pick is {{vars.selectedItem}}.", List.of("selected", "other"),
            List.of(F.text("title", "Heading", false), F.text("category", "Catalog category", false, "Only items in this category (leave empty for all)."),
                    F.select("itemType", "Item type", false, List.of("PRODUCT", "SERVICE", "ANY")), F.number("limit", "Show at most", false, "1 – 10, default 10")),
            "{ items, selected }.", "Shows a short note and takes 'other' when no published items match."),
    PRODUCT_DETAILS(Kind.CONVERSATION, "Product Details", "Shows one catalog item as a card with price, availability and its link button (e.g. checkout).", List.of("out"),
            List.of(F.text("itemId", "Item", false, "Default {{vars.selectedItem.id}}"), F.bool("showLink", "Show the item's link button", false, null)),
            "{ item }.", "Shows 'This item is no longer available' when the item is missing or hidden."),
    CHECKOUT_LINK(Kind.CONVERSATION, "Checkout Link", "Sends a button that opens the business's own checkout or order page. Payment always happens on that page — never in the chat.", List.of("out"),
            List.of(F.text("url", "Link", true, "https only, on an allowed link domain, e.g. https://shop.example.com/cart?sku={{vars.selectedItem.externalId}}"),
                    F.text("buttonText", "Title", false, "Default: Ready to check out"), F.area("text", "Message", false)),
            "{ url }.", "Placeholders are URL-encoded. A link that is not https on an allowed domain is not sent; the customer is told it isn't available."),
    SEND_MEDIA(Kind.CONVERSATION, "Photo / File", "Sends a photo you upload to ExiWave, with a title and caption, and optionally a button that opens a file or video on your website (e.g. a brochure PDF or a how-to video).", List.of("out"),
            List.of(F.image("imageUrl", "Photo", false, "JPG, PNG or WebP under 2 MB, uploaded to ExiWave (photos on other servers are not shown, so they can't see who opened the chat)."),
                    F.text("title", "Title", true), F.area("caption", "Caption", false),
                    F.text("link", "File or video link", false, "https on one of your allowed link domains, e.g. https://shop.example.com/brochure.pdf")),
            "{ sent }.", "Never fails; a link that isn't https on an allowed domain is left out."),
    USER_INPUT(Kind.CONVERSATION, "Ask a Question", "Asks for one value (name, order number, date…), waits, checks it and stores it in {{vars.<variable>}}.", List.of("out", "invalid"),
            List.of(F.area("prompt", "Question", true), F.text("variable", "Save answer as", true, "Variable name, e.g. orderNumber"),
                    F.select("inputType", "Answer type", false, List.of("TEXT", "NUMBER", "EMAIL", "PHONE", "DATE")),
                    F.text("pattern", "Must match (regex, optional)", false), F.number("attempts", "Attempts", false, "1 – 3, default 2")),
            "{ value }.", "Takes 'invalid' after the allowed attempts."),
    CONFIRMATION(Kind.CONVERSATION, "Confirmation", "Asks a yes/no question with buttons and waits. A chat reply is never treated as authorization for payments or account changes.", List.of("yes", "no", "other"),
            List.of(F.area("text", "Question", true)), "{ confirmed }.", "Takes 'other' after 2 unrecognised replies."),
    HANDOFF(Kind.CONVERSATION, "Human Handoff", "Tells the customer a person will reply and opens a support task for your team; the bot stops answering this chat until the task is resolved.", List.of("out"),
            List.of(F.area("message", "Message to the customer", false), F.text("title", "Task title", false),
                    F.select("priority", "Priority", false, List.of("LOW", "NORMAL", "HIGH"))),
            "{ taskId }.", "Idempotent per conversation step."),
    END_CONVERSATION(Kind.CONVERSATION, "End Conversation", "Sends an optional goodbye and closes the conversation. Saying Hi (or tapping Main menu) starts again.", List.of(),
            List.of(F.area("text", "Goodbye message", false), F.bool("offerMenu", "Offer a Main menu button", false, null)),
            "—", "Never fails."),
    FALLBACK(Kind.CONVERSATION, "Fallback Reply", "Says the request was not understood and offers the main menu (and a person, if a handoff flow exists). Ends this flow.", List.of(),
            List.of(F.area("text", "Message", false)), "—", "Never fails."),

    // ---- actions
    SEND_EMAIL(Kind.ACTION, "Send Email", "Sends an email from your mail account (connect it once under Connectors → Email).", List.of("out", "error"),
            List.of(F.connector("connectorId", "Email connector", false, "SMTP_EMAIL,SANDBOX"), F.text("to", "To", true), F.text("subject", "Subject", true), F.area("body", "Body", true)),
            "{ notificationId, status: SENT|SIMULATED }.", "Fails when no connector is configured or delivery fails; one send per execution+node (retries never double-send)."),
    SEND_SMS(Kind.ACTION, "Send SMS", "Sends an SMS through your SMS provider (connect it once under Connectors → SMS).", List.of("out", "error"),
            List.of(F.connector("connectorId", "SMS connector", false, "SMS_GATEWAY,SANDBOX"), F.text("to", "To (E.164)", true), F.area("message", "Message", true)),
            "{ notificationId, status }.", "Fails when no connector is configured or the gateway rejects the message."),
    SEND_NOTIFICATION(Kind.ACTION, "Send Notification", "In-app notification to an ExiWave user (e.g. the applicant).", List.of("out", "error"),
            List.of(F.text("recipient", "Recipient user id", true, "Usually {{request.applicantId}}"), F.text("title", "Title", true), F.area("message", "Message", true)),
            "{ notificationId, delivered }.", "Fails if the recipient is empty."),
    CALL_API(Kind.ACTION, "Call API", "Asks or tells one of your connected systems something (e.g. fetch a balance, save a booking). Its answer can be used in later steps.", List.of("out", "error"),
            List.of(F.connector("connectorId", "Connector", true, "HTTP_API,SANDBOX"), F.select("method", "Method", true, List.of("GET", "POST", "PUT", "PATCH", "DELETE")),
                    F.text("path", "Path", false, "Appended to the connector base URL, e.g. /applications/{{input.id}}"), F.keyValue("headers", "Headers"), F.area("body", "JSON body", false)),
            "{ status, body }.", "Fails on network errors, timeouts and non-2xx answers (429/5xx/timeouts are retried per the retry policy)."),
    ORDER_LOOKUP(Kind.ACTION, "Look up an order", "Asks your order system (Shopify, WooCommerce, Shiprocket or your own software, connected under Systems & APIs) about one order and puts its status in plain words: {{nodes.<this step>.output.summary}}.",
            List.of("found", "not_found", "error"),
            List.of(F.connector("connectorId", "Order system", true, "HTTP_API"), F.text("orderNumber", "Order number", true, "Usually {{vars.orderNumber}}")),
            "{ found, orderNumber, status, trackingUrl, trackingNumber, eta, summary }.",
            "'not_found' when the system has no such order; 'error' when it couldn't be asked — hand the chat to a person there."),
    ORDER_UPDATE(Kind.ACTION, "Record a return / exchange", "Notes the customer's return, exchange or cancellation request on the order in your system (Shopify: a note and tag; WooCommerce: an order note; your own software: the address you set). It never refunds or changes a payment — pair it with a task for your team.",
            List.of("out", "error"),
            List.of(F.connector("connectorId", "Order system", true, "HTTP_API"), F.text("orderNumber", "Order number", true, "Usually {{vars.orderNumber}}"),
                    F.select("kind", "Request", true, List.of("RETURN", "EXCHANGE", "CANCEL")), F.text("reason", "Reason", false, "e.g. {{vars.reason}}")),
            "{ recorded, where }.", "'out' with recorded=false when the system can't take notes (e.g. Shiprocket); 'error' when it refused."),
    PAYMENT_LINK(Kind.ACTION, "Payment Link", "Creates a payment link in your own Razorpay account (connect it once under Connectors → Razorpay) for the amount you set. In a chat the customer gets a Pay button; the money goes straight to you — ExiWave never handles it.",
            List.of("out", "error"),
            List.of(F.connector("connectorId", "Razorpay connector", true, "HTTP_API,SANDBOX"), F.text("amount", "Amount (₹)", true, "e.g. 499 or {{vars.selectedItem.price}}"),
                    F.text("description", "What it's for", true, "Shown on the payment page, e.g. Order {{vars.orderNumber}}"),
                    F.number("expiresInHours", "Link expires after (hours)", false, "1 – 720, default 24")),
            "{ id, url, amount, status }.", "'error' when Razorpay refuses (wrong keys, amount too small) — hand the chat to a person there."),
    PAYMENT_STATUS(Kind.ACTION, "Check Payment", "Asks your Razorpay account whether a payment link was paid: goes the paid, pending or not paid way. Pair it with a \"I've paid\" button after a Payment Link.",
            List.of("paid", "pending", "not_paid", "error"),
            List.of(F.connector("connectorId", "Razorpay connector", true, "HTTP_API,SANDBOX"), F.text("linkId", "Payment link", true, "Usually {{nodes.<payment link step>.output.id}}")),
            "{ status, amountPaid }.", "'not_paid' for expired or cancelled links; 'error' when Razorpay couldn't be asked."),
    UPDATE_RECORD(Kind.ACTION, "Update Service Record", "Updates the status of the service request that started this execution.", List.of("out", "error"),
            List.of(F.select("status", "New status", true, List.of("IN_REVIEW", "APPROVED", "REJECTED", "COMPLETED", "FAILED")), F.text("note", "Note", false)),
            "{ requestId, reference, status }.", "Fails when the execution has no service request."),
    CREATE_REVIEW_TASK(Kind.ACTION, "Create Review Task", "Gives your team a task to check something by hand.", List.of("out", "error"),
            List.of(F.text("title", "Title", true), F.area("details", "Details", false), F.select("priority", "Priority", false, List.of("LOW", "NORMAL", "HIGH"))),
            "{ taskId }.", "Idempotent per execution+node."),
    SEND_ALERT(Kind.ACTION, "Send Security Alert", "Sends an alert into a linked customer's chat with your business account (e.g. a card payment or new login), optionally asking \"Was this you?\". Customers link their account with a one-time code you give them.", List.of("sent", "not_delivered"),
            List.of(F.business("businessAccountId", "Business account", true), F.text("customerRef", "Customer number", true, "Your id for the customer, e.g. {{input.customerId}}"),
                    F.select("severity", "Severity", false, List.of("LOW", "MEDIUM", "HIGH", "CRITICAL")), F.text("title", "Title", true, "Short, no personal data, e.g. Card payment"),
                    F.area("message", "Message", true), F.bool("askConfirmation", "Ask \"Was this you?\"", false, "Yes / No buttons; \"No\" opens a HIGH priority task for your team."),
                    F.text("eventRef", "Event reference", false, "Your transaction / event id, e.g. {{input.eventId}}")),
            "{ alertId, status } or { reason }.", "not_delivered when the customer has not linked their account, blocked the business, or received too many alerts (10 per hour)."),
    CREATE_SUPPORT_TICKET(Kind.ACTION, "Create Support Ticket", "Opens a support ticket so your team follows up.", List.of("out", "error"),
            List.of(F.text("title", "Title", true), F.area("details", "Details", false), F.select("priority", "Priority", false, List.of("LOW", "NORMAL", "HIGH"))),
            "{ taskId }.", "Idempotent per execution+node."),
    APPROVAL(Kind.ACTION, "Approval", "Asks chosen people to approve or reject, then waits (hours or days) without holding anything: the workflow continues on approved, rejected or expired. Chain several for Manager → Finance → Director.",
            List.of("approved", "rejected", "expired"),
            List.of(F.text("title", "What to approve", true, "e.g. Purchase of {{input.item}} for ₹{{input.amount}}"), F.area("details", "Details for the approver", false),
                    F.members("approvers", "Approvers", false, "People in your team who can decide"),
                    F.select("approverRole", "Or everyone with the role", false, List.of("ORG_OWNER", "ORG_ADMIN", "PUBLISHER", "OPERATOR", "SUPPORT_AGENT")),
                    F.select("mode", "Decision", false, List.of("ANY", "ALL")),
                    F.number("deadlineHours", "Expires after (hours)", false, "1–720, default 72; then the 'expired' branch runs"),
                    F.number("escalateAfterHours", "Remind owners and admins after (hours)", false, "Optional, before the deadline"),
                    F.bool("allowSelfApproval", "The person who started it may approve", false, "Off by default")),
            "{ approvalId, decision, decidedBy[], comments[] }.", "ANY: the first approve or any reject decides. ALL: every approver must approve; one reject decides. Not allowed in customer chats."),

    // ---- logic
    CONDITION(Kind.LOGIC, "Condition", "Goes one way if something is true (e.g. amount over ₹10,000) and another way if not.", List.of("true", "false"),
            List.of(F.conditions("conditions", "Conditions"), F.select("match", "Match", false, List.of("ALL", "ANY"))),
            "{ result }.", "A missing field compares as empty; never throws."),
    VALIDATE(Kind.LOGIC, "Validate Data", "Checks the details are complete and look right (e.g. a 10-digit phone), then goes the valid or invalid way.", List.of("valid", "invalid"),
            List.of(F.rules("rules", "Rules")), "{ valid, errors[] }.", "Never throws; invalid data takes the invalid branch."),
    TRANSFORM(Kind.LOGIC, "Transform / Enrich", "Works out or remembers values to use later (e.g. a total, or a customer's full name).", List.of("out"),
            List.of(F.keyValue("set", "Set variables")), "The variables that were set.", "Never throws; unresolved placeholders become empty."),
    WAIT(Kind.LOGIC, "Wait", "Pauses the workflow for minutes, hours or days, then continues — e.g. send a reminder 2 days after a booking. Nothing is held while it waits. Not for customer chats.", List.of("out"),
            List.of(F.number("amount", "Wait for", true, "e.g. 2"), F.select("unit", "Unit", true, List.of("MINUTES", "HOURS", "DAYS"))),
            "{ waitedUntil }.", "Test runs don't wait. At most 30 days."),
    PARALLEL(Kind.LOGIC, "Do at the Same Time", "Runs the steps connected to 'Each' (up to 5, e.g. an email, an SMS and a Call API) at the same time, waits for all of them, then continues from 'All done'. Each step's result is available as usual. Not for customer chats.",
            List.of("each", "done", "error"), List.of(),
            "{ steps: { <step id>: ok|failed } }.", "Takes 'error' (when connected) if any of the steps failed; otherwise continues from 'All done'."),
    SWITCH(Kind.LOGIC, "Switch", "Picks a path by a value — e.g. Gold, Silver or anything else — like a menu for your workflow.", List.of("default"),
            List.of(F.text("value", "Value", true, "e.g. {{vars.selectedItem.category}}"), F.options("cases", "Cases", true, 10, "Branch id + the value it matches.")),
            "{ value, matched }.", "Never throws.");

    public enum Kind { TRIGGER, ACTION, LOGIC, CONVERSATION }

    private final Kind kind;
    private final String label;
    private final String description;
    private final List<String> ports;
    private final List<F> fields;
    private final String output;
    private final String failure;
    /** OPTIONS field whose option ids are additional output ports (menus, buttons, switch cases); null = static ports only. */
    private final String portField;

    NodeType(Kind kind, String label, String description, List<String> ports, List<F> fields, String output, String failure) {
        this.kind = kind;
        this.label = label;
        this.description = description;
        this.ports = kind == Kind.TRIGGER ? List.of("out") : ports;
        this.portField = fields.stream().filter(f -> "OPTIONS".equals(f.kind())).map(F::name).findFirst().orElse(null);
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
    public String portField() { return portField; }
    /** A conversation trigger: the workflow runs inside a business chat. */
    public boolean isConversationTrigger() { return this == TRIGGER_GREETING || this == TRIGGER_KEYWORD || this == TRIGGER_MESSAGE || this == TRIGGER_MENU_SELECTION; }
    /** Steps that wait for the customer's reply. */
    public boolean waitsForInput() { return this == SERVICE_MENU || this == BUTTON_MENU || this == PRODUCT_LIST || this == USER_INPUT || this == CONFIRMATION; }

    /** Output ports of a concrete node: option ids (menus, buttons, switch cases) followed by the static ports. */
    public List<String> portsFor(java.util.Map<String, Object> config) {
        if (portField == null) return ports;
        List<String> out = new java.util.ArrayList<>();
        Object opts = config == null ? null : config.get(portField);
        if (opts instanceof List<?> l) for (Object o : l) if (o instanceof java.util.Map<?, ?> m && m.get("id") != null) out.add(String.valueOf(m.get("id")));
        out.addAll(ports);
        return out;
    }
    /**
     * 23 Dec (workflow audit): steps that wait on another system over the network. Live chats run them with no database
     * transaction or lock held (BusinessChatRuntime).
     */
    public boolean remote() {
        return this == CALL_API || this == ORDER_LOOKUP || this == ORDER_UPDATE || this == SEND_EMAIL || this == SEND_SMS || this == PAYMENT_LINK || this == PAYMENT_STATUS;
    }

    /** A remote step that only reads (safe to run in the simulator and to repeat). */
    public boolean readOnly(java.util.Map<String, Object> config) {
        if (this == ORDER_LOOKUP || this == PAYMENT_STATUS) return true;
        if (this != CALL_API) return false;
        Object m = config == null ? null : config.get("method");
        return m == null || "GET".equalsIgnoreCase(String.valueOf(m));
    }

    /** Nodes with external side effects: simulated in test runs, never re-sent on node retry. */
    public boolean sideEffect() {
        return this == SEND_EMAIL || this == SEND_SMS || this == SEND_NOTIFICATION || this == CALL_API || this == ORDER_UPDATE || this == UPDATE_RECORD
                || this == CREATE_REVIEW_TASK || this == CREATE_SUPPORT_TICKET || this == HANDOFF || this == PAYMENT_LINK;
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
        static F business(String n, String l, boolean r) { return new F(n, l, "BUSINESS", r, null, null); }
        static F list(String n, String l, boolean r, String help) { return new F(n, l, "LIST", r, null, help); }
        static F bool(String n, String l, boolean r, String help) { return new F(n, l, "BOOL", r, null, help); }
        /** A photo uploaded to ExiWave (the console's upload button; the catalog photo address). */
        static F image(String n, String l, boolean r, String help) { return new F(n, l, "IMAGE", r, null, help); }
        /** Options with ids (become ports); options list carries the maximum count. */
        /** Several members of the organization (user ids). */
        static F members(String n, String l, boolean r, String help) { return new F(n, l, "MEMBERS", r, null, help); }
        static F options(String n, String l, boolean r, int max, String help) { return new F(n, l, "OPTIONS", r, List.of(String.valueOf(max)), help); }
    }
}
