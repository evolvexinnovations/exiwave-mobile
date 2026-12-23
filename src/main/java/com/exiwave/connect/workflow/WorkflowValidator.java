package com.exiwave.connect.workflow;

import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;

import java.util.*;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * Structural + configuration validation. Drafts may be saved with errors; publishing requires none.
 * Rules: 1..100 nodes, unique safe ids, exactly one trigger (no incoming edges), edges reference real
 * nodes through ports the source actually has, no duplicates, no cycles (so executions are bounded),
 * every node reachable from the trigger, required config present, connectors/services belong to the org.
 */
public final class WorkflowValidator {
    /** Big shops and offices build big chats; this only stops runaway definitions (performance-tested at 500 steps). */
    public static final int MAX_NODES = 500;
    public static final int MAX_EDGES = 1500;

    public record Issue(String severity, String nodeId, String message) {
        static Issue error(String nodeId, String m) { return new Issue("ERROR", nodeId, m); }
        static Issue warning(String nodeId, String m) { return new Issue("WARNING", nodeId, m); }
    }

    public record Result(List<Issue> issues) {
        @com.fasterxml.jackson.annotation.JsonProperty("valid")
        public boolean valid() { return issues.stream().noneMatch(i -> i.severity().equals("ERROR")); }
    }

    /** Org lookups: connector id → its type (empty when not in the org); service id → exists in org. */
    public interface Lookups {
        Optional<String> connectorType(UUID id);
        boolean serviceExists(UUID id);
        /** Business account id → belongs to the org. */
        default boolean businessAccountExists(UUID id) { return false; }
        /** The organization's allowed link domains (checkout links). */
        default List<String> allowedLinkDomains() { return List.of(); }
    }

    public static final int MAX_WAITS = 25;
    /** Message texts customers read (CALL_API urls and checkout-link urls have their own rules). */
    private static final List<String> LINK_SCANNED_KEYS = List.of("text", "message", "body", "title", "subject", "details");
    /** Alerts that ask the customer to send secrets are what fraudsters send; never let a workflow do it. */
    private static final java.util.regex.Pattern SENSITIVE_ASK = java.util.regex.Pattern.compile(
            "(?i)(?<!never )(?<!not )(?<!n't )\\b(send|share|reply|enter|type|tell|give|provide)\\b[^.?!]{0,40}\\b(otp|one[- ]time (pass)?code|pin|cvv|password|passcode|card number)\\b");
    private static final java.util.regex.Pattern OPTION_ID = java.util.regex.Pattern.compile("[a-z0-9][a-z0-9_-]{0,31}");
    private static final java.util.regex.Pattern VARIABLE = java.util.regex.Pattern.compile("[A-Za-z][A-Za-z0-9_]{0,31}");
    /** Chat answers must never be stored under names that suggest credentials or payment data. */
    private static final java.util.regex.Pattern SECRET_LIKE = java.util.regex.Pattern.compile("(?i)(?!pincode)(.*(password|passcode|passwd|cvv|cvc|cardnumber|cardno|creditcard|debitcard|secret|token|iban|aadhaar|upipin|mpin).*|(otp|pin|pan|ssn|pwd|card)([0-9_].*|number|no|code)?)");
    private static final java.util.Set<String> STATIC_PORT_NAMES = java.util.Set.of("out", "error", "other", "selected", "invalid", "yes", "no", "default", "true", "false", "valid");

    private WorkflowValidator() {}

    public static Result validate(WorkflowDefinition def, Lookups lookups, int maxRetryAttempts, long maxBackoffMs) {
        List<Issue> out = new ArrayList<>();
        List<Node> nodes = def.nodes();
        if (nodes.isEmpty()) { out.add(Issue.error(null, "Add a trigger to start the workflow.")); return new Result(out); }
        if (nodes.size() > MAX_NODES) out.add(Issue.error(null, "A workflow can have at most " + MAX_NODES + " nodes."));
        if (def.edges().size() > MAX_EDGES) out.add(Issue.error(null, "A workflow can have at most " + MAX_EDGES + " connections."));

        Map<String, Node> byId = new LinkedHashMap<>();
        for (Node n : nodes) {
            if (n.id() == null || !n.id().matches("[A-Za-z0-9_-]{1,64}")) { out.add(Issue.error(n.id(), "Node id is invalid.")); continue; }
            if (byId.put(n.id(), n) != null) out.add(Issue.error(n.id(), "Duplicate node id."));
            if (NodeType.parse(n.type()).isEmpty()) out.add(Issue.error(n.id(), "Unknown node type " + n.type() + "."));
            if (n.label() != null && n.label().length() > 120) out.add(Issue.error(n.id(), "Label is too long."));
        }
        List<Node> triggers = nodes.stream().filter(n -> NodeType.parse(n.type()).map(NodeType::isTrigger).orElse(false)).toList();
        if (triggers.isEmpty()) out.add(Issue.error(null, "The workflow needs a trigger."));
        if (triggers.size() > 1) {
            // Say which triggers clash and what to keep (a chat workflow keeps its conversation trigger).
            String names = triggers.stream().map(t -> "\"" + label(t) + "\"").collect(java.util.stream.Collectors.joining(", "));
            boolean hasChatTrigger = triggers.stream().anyMatch(t -> NodeType.parse(t.type()).map(NodeType::isConversationTrigger).orElse(false));
            out.add(Issue.error(null, "Only one trigger is allowed per workflow — this one has " + triggers.size() + ": " + names + "."
                    + (hasChatTrigger ? " For a chat workflow keep the customer-message trigger (e.g. Greeting) and delete the others; test it with Simulate chat." : " Keep one and delete the others.")));
        }

        Map<String, List<Edge>> outgoing = new HashMap<>();
        Set<String> seen = new HashSet<>();
        for (Edge e : def.edges()) {
            Node s = byId.get(e.source()), t = byId.get(e.target());
            if (s == null || t == null) { out.add(Issue.error(e.source(), "A connection points to a missing node.")); continue; }
            if (e.source().equals(e.target())) { out.add(Issue.error(e.source(), "A node cannot connect to itself.")); continue; }
            NodeType st = NodeType.parse(s.type()).orElse(null), tt = NodeType.parse(t.type()).orElse(null);
            if (tt != null && tt.isTrigger()) out.add(Issue.error(t.id(), "A trigger cannot have incoming connections."));
            if (st != null && !st.portsFor(s.cfg()).contains(e.port())) out.add(Issue.error(s.id(), "\"" + label(s) + "\" has no '" + e.port() + "' output."));
            if (!seen.add(e.source() + ">" + e.port() + ">" + e.target())) out.add(Issue.warning(s.id(), "Duplicate connection."));
            outgoing.computeIfAbsent(e.source(), k -> new ArrayList<>()).add(e);
        }

        // cycle detection (iterative DFS colouring) — loops are forbidden, which bounds every execution
        Map<String, Integer> colour = new HashMap<>();
        for (String start : byId.keySet()) {
            if (colour.containsKey(start)) continue;
            Deque<Iterator<Edge>> stack = new ArrayDeque<>();
            Deque<String> path = new ArrayDeque<>();
            colour.put(start, 1); path.push(start); stack.push(outgoing.getOrDefault(start, List.of()).iterator());
            boolean cycle = false;
            while (!stack.isEmpty() && !cycle) {
                Iterator<Edge> it = stack.peek();
                if (it.hasNext()) {
                    String next = it.next().target();
                    Integer c = colour.get(next);
                    if (c == null) { colour.put(next, 1); path.push(next); stack.push(outgoing.getOrDefault(next, List.of()).iterator()); }
                    else if (c == 1) { out.add(Issue.error(next, "The workflow contains a loop.")); cycle = true; }
                } else { colour.put(path.pop(), 2); stack.pop(); }
            }
            if (cycle) break;
        }

        if (triggers.size() == 1) {
            Set<String> reach = new HashSet<>();
            Deque<String> q = new ArrayDeque<>(List.of(triggers.get(0).id()));
            while (!q.isEmpty()) {
                String id = q.poll();
                if (!reach.add(id)) continue;
                for (Edge e : outgoing.getOrDefault(id, List.of())) q.add(e.target());
            }
            for (Node n : nodes) if (!reach.contains(n.id())) out.add(Issue.error(n.id(), "\"" + label(n) + "\" is not connected to the trigger."));
            if (outgoing.getOrDefault(triggers.get(0).id(), List.of()).isEmpty() && nodes.size() == 1)
                out.add(Issue.warning(triggers.get(0).id(), "The trigger is not connected to any action."));
        }

        for (Node n : nodes) NodeType.parse(n.type()).ifPresent(t -> config(n, t, outgoing.getOrDefault(n.id(), List.of()), lookups, maxRetryAttempts, maxBackoffMs, out));

        // Fraud check: links a workflow sends to people must be https, not shortened, and on the organization's own domains.
        for (Node n : nodes) {
            List<String> texts = new ArrayList<>();
            for (String k : LINK_SCANNED_KEYS) if (n.cfg().get(k) instanceof String v) texts.add(v);
            for (String problem : com.exiwave.connect.trust.FraudChecks.linkProblems(texts, lookups.allowedLinkDomains()))
                out.add(Issue.error(n.id(), "\"" + label(n) + "\": " + problem));
        }

        // conversation rules: chat steps need a conversation trigger, and bounded waiting
        boolean chat = triggers.size() == 1 && NodeType.parse(triggers.get(0).type()).map(NodeType::isConversationTrigger).orElse(false);
        long waits = 0;
        for (Node n : nodes) {
            NodeType t = NodeType.parse(n.type()).orElse(null);
            if (t == null) continue;
            if (t.kind() == NodeType.Kind.CONVERSATION && !chat && triggers.size() <= 1)   // with several triggers, the single error above says what to fix
                out.add(Issue.error(n.id(), "\"" + label(n) + "\" is a chat step: use a conversation trigger (Greeting, Keyword, Any Message or Catalog Selection)."));
            if (t.waitsForInput()) waits++;
            if (t.waitsForInput() || t == NodeType.SWITCH) {
                Set<String> connected = new HashSet<>();
                for (Edge e : outgoing.getOrDefault(n.id(), List.of())) connected.add(e.port());
                for (String port : t.portsFor(n.cfg())) if (!connected.contains(port) && !port.equals("other") && !port.equals("default") && !port.equals("invalid"))
                    out.add(Issue.warning(n.id(), "\"" + label(n) + "\": '" + port + "' is not connected — choosing it ends the conversation."));
            }
        }
        if (waits > MAX_WAITS) out.add(Issue.error(null, "A conversation can ask at most " + MAX_WAITS + " questions."));
        for (Node n : nodes) {
            if (!"APPROVAL".equals(n.type())) continue;
            Map<String, Object> c = n.cfg();
            if (chat) out.add(Issue.error(n.id(), "\"" + label(n) + "\": approvals can take days, so they can't run inside a customer chat. Use a background workflow (API, webhook, form, schedule or manual)."));
            boolean people = c.get("approvers") instanceof List<?> l && !l.isEmpty();
            boolean role = c.get("approverRole") != null && !String.valueOf(c.get("approverRole")).isBlank();
            if (!people && !role) out.add(Issue.error(n.id(), "\"" + label(n) + "\": choose the approvers or a role."));
            Object d = c.get("deadlineHours");
            if (d != null && !String.valueOf(d).isBlank()) {
                Integer h = d instanceof Number num ? Integer.valueOf(num.intValue()) : (String.valueOf(d).trim().matches("\\d{1,6}") ? Integer.valueOf(String.valueOf(d).trim()) : null);
                if (h == null || h < 1 || h > 720) out.add(Issue.error(n.id(), "\"" + label(n) + "\": 'Expires after' must be 1 to 720 hours."));
            }
        }
        // 23 Dec (workflow audit F7): new steps
        for (Node n : nodes) {
            NodeType t = NodeType.parse(n.type()).orElse(null);
            if (t == null) continue;
            Map<String, Object> c = n.cfg();
            switch (t) {
                case WAIT -> {
                    if (chat) out.add(Issue.error(n.id(), "\"" + label(n) + "\": the customer is waiting in a chat, so Wait can't be used there. Use it in a background workflow (schedule, form, API, webhook or manual)."));
                    Integer a = intOrNull(c.get("amount"));
                    String unit = c.get("unit") == null ? "" : String.valueOf(c.get("unit"));
                    long minutes = a == null ? -1 : switch (unit) { case "MINUTES" -> a; case "HOURS" -> a * 60L; case "DAYS" -> a * 1440L; default -> -1; };
                    if (minutes < 1 || minutes > 30L * 1440) out.add(Issue.error(n.id(), "\"" + label(n) + "\": wait between 1 minute and 30 days."));
                }
                case PARALLEL -> {
                    if (chat) out.add(Issue.error(n.id(), "\"" + label(n) + "\": a chat follows one path, so 'Do at the same time' can't be used there."));
                    List<Edge> each = outgoing.getOrDefault(n.id(), List.of()).stream().filter(e -> "each".equals(e.port())).toList();
                    if (each.isEmpty()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": connect the steps to run to 'Each'."));
                    if (each.size() > MAX_PARALLEL) out.add(Issue.error(n.id(), "\"" + label(n) + "\": at most " + MAX_PARALLEL + " steps can run at the same time."));
                    for (Edge e : each) {
                        Node child = byId.get(e.target());
                        NodeType ct = child == null ? null : NodeType.parse(child.type()).orElse(null);
                        if (ct == null) continue;
                        if (ct.kind() != NodeType.Kind.ACTION || ct == NodeType.APPROVAL)
                            out.add(Issue.error(child.id(), "\"" + label(child) + "\": only action steps (email, SMS, Call API, tasks…) can run at the same time."));
                        if (!outgoing.getOrDefault(child.id(), List.of()).isEmpty())
                            out.add(Issue.error(child.id(), "\"" + label(child) + "\" runs at the same time as others: connect what comes next to 'All done' of \"" + label(n) + "\", not to this step."));
                    }
                }
                case SEND_MEDIA -> {
                    Object img = c.get("imageUrl");
                    if (img != null && !String.valueOf(img).isBlank() && !String.valueOf(img).matches("https?://[^\\s]+/public/catalog/images/[0-9a-f-]{36}"))
                        out.add(Issue.error(n.id(), "\"" + label(n) + "\": upload the photo to ExiWave with the Upload button (photos on other servers aren't shown in the chat)."));
                }
                case PAYMENT_LINK -> {
                    Object amt = c.get("amount");
                    String s = amt == null ? "" : String.valueOf(amt).trim();
                    if (!s.isEmpty() && !s.contains("{{")) {
                        Long paise = com.exiwave.connect.engine.NodeHandlers.rupeesToPaise(s);
                        if (paise == null || paise < 100) out.add(Issue.error(n.id(), "\"" + label(n) + "\": the amount must be at least ₹1, e.g. 499 or 1,299.50."));
                    }
                }
                default -> { }
            }
        }
        if (chat) {
            Map<String, Integer> perPort = new HashMap<>();
            for (Edge e : def.edges()) if (perPort.merge(e.source() + "\u0000" + e.port(), 1, Integer::sum) == 2)
                out.add(Issue.error(e.source(), "\"" + label(byId.getOrDefault(e.source(), new Node(e.source(), null, null, null, null, null, null))) + "\": in a chat flow each output connects to one step (the conversation follows a single path)."));
            // The customer waits while the steps after a message run: many calls to outside systems in a row make the reply slow.
            Map<String, Integer> memo = new HashMap<>();
            for (Node n : nodes) {
                NodeType t = NodeType.parse(n.type()).orElse(null);
                if (t == null || !(t.isTrigger() || t.waitsForInput())) continue;
                int calls = 0;
                for (Edge e : outgoing.getOrDefault(n.id(), List.of())) calls = Math.max(calls, externalCallsUntilPause(e.target(), byId, outgoing, memo, 0));
                if (calls > MAX_CALLS_BEFORE_REPLY)
                    out.add(Issue.warning(n.id(), "After \"" + label(n) + "\" up to " + calls + " steps call outside systems before the customer gets a reply. "
                            + "Each can take seconds, and a chat stops after 30 s: ask a question or send a message in between, or move some calls to a background workflow."));
            }
        }
        return new Result(out);
    }

    static final int MAX_CALLS_BEFORE_REPLY = 5;
    static final int MAX_PARALLEL = 5;

    private static Integer intOrNull(Object o) {
        if (o instanceof Number n) return n.intValue();
        String s = o == null ? "" : String.valueOf(o).trim();
        return s.matches("\\d{1,6}") ? Integer.valueOf(s) : null;
    }

    private static boolean callsOutside(NodeType t) {
        return t.remote();
    }

    /** Most outside calls on any path from {@code id} until the conversation pauses (a question/menu) or ends. DAG: memoised. */
    private static int externalCallsUntilPause(String id, Map<String, Node> byId, Map<String, List<Edge>> outgoing, Map<String, Integer> memo, int depth) {
        if (depth > 600) return 0;
        Integer known = memo.get(id);
        if (known != null) return known;
        Node n = byId.get(id);
        NodeType t = n == null ? null : NodeType.parse(n.type()).orElse(null);
        if (t == null || t.waitsForInput()) { memo.put(id, 0); return 0; }
        int best = 0;
        for (Edge e : outgoing.getOrDefault(id, List.of())) best = Math.max(best, externalCallsUntilPause(e.target(), byId, outgoing, memo, depth + 1));
        int v = best + (callsOutside(t) ? 1 : 0);
        memo.put(id, v);
        return v;
    }

    private static void config(Node n, NodeType t, List<Edge> outs, Lookups lookups, int maxAttempts, long maxBackoff, List<Issue> out) {
        Map<String, Object> c = n.cfg();
        for (NodeType.F f : t.fields()) {
            Object v = c.get(f.name());
            if (f.required() && blank(v)) out.add(Issue.error(n.id(), "\"" + label(n) + "\": " + f.label() + " is required."));
            if (!blank(v) && f.kind().equals("SELECT") && f.options() != null && !f.options().contains(String.valueOf(v)))
                out.add(Issue.error(n.id(), "\"" + label(n) + "\": " + f.label() + " has an unsupported value."));
            if (!blank(v) && f.kind().equals("CONNECTOR")) {
                UUID id = uuid(v);
                Optional<String> type = id == null ? Optional.empty() : lookups.connectorType(id);
                if (type.isEmpty()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": the selected connector does not exist."));
                else if (!f.options().contains(type.get())) out.add(Issue.error(n.id(), "\"" + label(n) + "\": a " + type.get() + " connector cannot be used here."));
            }
            if (!blank(v) && f.kind().equals("SERVICE") && (uuid(v) == null || !lookups.serviceExists(uuid(v))))
                out.add(Issue.error(n.id(), "\"" + label(n) + "\": the selected service does not exist."));
        }
        if (t == NodeType.TRIGGER_SCHEDULE) {
            boolean hasTime = c.get("time") != null && !String.valueOf(c.get("time")).isBlank();
            try { ScheduleRule.fromConfig(c); } catch (IllegalArgumentException e) { out.add(Issue.error(n.id(), "Schedule: " + e.getMessage())); }
            if (!hasTime && blank(c.get("intervalMinutes"))) out.add(Issue.error(n.id(), "Schedule: choose a time (e.g. 09:00), or how many minutes between runs."));
            if (hasTime && !blank(c.get("intervalMinutes"))) out.add(Issue.warning(n.id(), "Schedule: a time is set, so \"every N minutes\" is ignored."));
            Object v = hasTime ? null : c.get("intervalMinutes");
            Double d = v instanceof Number num ? num.doubleValue() : (v instanceof String s && s.matches("\\d{1,6}") ? Double.valueOf(s) : null);
            if (d != null && (d < 5 || d > 10080)) out.add(Issue.error(n.id(), "Schedule interval must be between 5 and 10080 minutes."));
            if (v != null && d == null) out.add(Issue.error(n.id(), "Schedule interval must be a number."));
        }
        if (t == NodeType.CONDITION) {
            Object conds = c.get("conditions");
            if (!(conds instanceof List<?> l) || l.isEmpty()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": add at least one condition."));
            if (outs.isEmpty()) out.add(Issue.warning(n.id(), "\"" + label(n) + "\" has no branches connected."));
        }
        if (t == NodeType.VALIDATE && (!(c.get("rules") instanceof List<?> l) || l.isEmpty()))
            out.add(Issue.error(n.id(), "\"" + label(n) + "\": add at least one rule."));
        if (t == NodeType.VALIDATE && c.get("rules") instanceof List<?> rules)
            for (Object r : rules) {
                // a rule that checks nothing would always pass: say so instead of silently accepting everything
                if (!(r instanceof Map<?, ?> m) || blank(m.get("field"))) { out.add(Issue.error(n.id(), "\"" + label(n) + "\": every rule needs a field.")); break; }
                boolean checks = Boolean.TRUE.equals(m.get("required")) || "true".equals(String.valueOf(m.get("required"))) || !blank(m.get("pattern")) || !blank(m.get("maxLength"));
                if (!checks) { out.add(Issue.error(n.id(), "\"" + label(n) + "\": the rule for " + m.get("field") + " doesn't check anything — tick Required, or add a pattern or a maximum length.")); break; }
            }
        if (!blank(c.get("businessAccountId")) && t.fields().stream().anyMatch(f -> f.kind().equals("BUSINESS"))) {
            UUID id = uuid(c.get("businessAccountId"));
            if (id == null || !lookups.businessAccountExists(id)) out.add(Issue.error(n.id(), "\"" + label(n) + "\": the selected business account does not exist."));
        }
        for (NodeType.F f : t.fields()) {
            Object v = c.get(f.name());
            if (f.kind().equals("OPTIONS") && !blank(v)) options(n, f, v, t == NodeType.BUTTON_MENU ? 24 : t == NodeType.SWITCH ? 100 : 40, out);
            if (f.kind().equals("LIST") && !blank(v)) {
                if (!(v instanceof List<?> l) || l.size() > 20 || l.stream().anyMatch(x -> !(x instanceof String str) || str.isBlank() || str.length() > 40))
                    out.add(Issue.error(n.id(), "\"" + label(n) + "\": " + f.label() + " must be up to 20 entries of at most 40 characters."));
            }
        }
        if (t == NodeType.USER_INPUT) {
            String var = c.get("variable") == null ? "" : String.valueOf(c.get("variable"));
            if (!var.isBlank() && !VARIABLE.matcher(var).matches()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": variable name must start with a letter and use letters, digits or _ (max 32)."));
            else if (SECRET_LIKE.matcher(var).matches()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": never collect passwords, OTPs, PINs or card details in a chat."));
            Object p = c.get("pattern");
            if (!blank(p)) { try { java.util.regex.Pattern.compile(String.valueOf(p)); } catch (Exception ex) { out.add(Issue.error(n.id(), "\"" + label(n) + "\": the pattern is not a valid regular expression.")); } }
            Integer att = intOf(c.get("attempts"));
            if (c.get("attempts") != null && (att == null || att < 1 || att > 3)) out.add(Issue.error(n.id(), "\"" + label(n) + "\": attempts must be 1 – 3."));
        }
        if (t == NodeType.CHECKOUT_LINK && !blank(c.get("url"))) {
            String url = String.valueOf(c.get("url")).trim();
            // The host must be fixed: placeholders may only fill the path and query.
            String probe = url.replaceAll("\\{\\{[^}]{0,200}}}", "x");
            int hostEnd = url.indexOf('/', Math.min(url.length(), 8));
            String hostPart = hostEnd < 0 ? url : url.substring(0, hostEnd);
            if (hostPart.contains("{{")) out.add(Issue.error(n.id(), "\"" + label(n) + "\": the link's domain must be written out, not a placeholder."));
            else if (lookups.allowedLinkDomains().isEmpty()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": add your shop's domain to the allowed link domains (Settings) first."));
            else {
                try { com.exiwave.connect.support.LinkPolicy.requireAllowed(probe, lookups.allowedLinkDomains(), "The link"); }
                catch (com.exiwave.common.error.ApiException e) { out.add(Issue.error(n.id(), "\"" + label(n) + "\": " + e.getMessage())); }
            }
        }
        if (t == NodeType.SEND_ALERT) {
            for (String f : List.of("title", "message")) {
                String v = c.get(f) == null ? "" : String.valueOf(c.get(f));
                if (SENSITIVE_ASK.matcher(v).find()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": an alert must never ask for an OTP, PIN, password or card number."));
            }
        }
        if (t == NodeType.PRODUCT_LIST && c.get("limit") != null) {
            Integer lim = intOf(c.get("limit"));
            if (lim == null || lim < 1 || lim > 10) out.add(Issue.error(n.id(), "\"" + label(n) + "\": show between 1 and 10 items."));
        }
        if (n.retry() != null) {
            if (n.retry().maxAttempts() < 1 || n.retry().maxAttempts() > maxAttempts) out.add(Issue.error(n.id(), "Retry attempts must be between 1 and " + maxAttempts + "."));
            if (n.retry().backoffMs() < 0 || n.retry().backoffMs() > maxBackoff) out.add(Issue.error(n.id(), "Retry backoff must be at most " + maxBackoff + " ms."));
        }
        if (n.timeoutMs() != null && (n.timeoutMs() < 1000 || n.timeoutMs() > 60000)) out.add(Issue.error(n.id(), "Node timeout must be between 1000 and 60000 ms."));
    }

    private static void options(Node n, NodeType.F f, Object v, int maxLabel, List<Issue> out) {
        int max = f.options() == null || f.options().isEmpty() ? 10 : Integer.parseInt(f.options().get(0));
        if (!(v instanceof List<?> l)) { out.add(Issue.error(n.id(), "\"" + label(n) + "\": " + f.label() + " must be a list.")); return; }
        if (l.size() > max) out.add(Issue.error(n.id(), "\"" + label(n) + "\": at most " + max + " " + f.label().toLowerCase() + "."));
        Set<String> ids = new HashSet<>();
        for (Object o : l) {
            if (!(o instanceof Map<?, ?> m)) { out.add(Issue.error(n.id(), "\"" + label(n) + "\": every option needs an id and a label.")); continue; }
            String id = m.get("id") == null ? "" : String.valueOf(m.get("id"));
            String lab = m.get("label") == null ? "" : String.valueOf(m.get("label"));
            if (!OPTION_ID.matcher(id).matches()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": option id '" + id + "' must be lower-case letters, digits, - or _ (max 32)."));
            else if (STATIC_PORT_NAMES.contains(id)) out.add(Issue.error(n.id(), "\"" + label(n) + "\": '" + id + "' is reserved; choose another option id."));
            else if (!ids.add(id)) out.add(Issue.error(n.id(), "\"" + label(n) + "\": option id '" + id + "' is used twice."));
            if (lab.isBlank()) out.add(Issue.error(n.id(), "\"" + label(n) + "\": option '" + id + "' needs a label."));
            else if (lab.length() > maxLabel) out.add(Issue.error(n.id(), "\"" + label(n) + "\": '" + lab + "' is longer than " + maxLabel + " characters."));
        }
    }

    static Integer intOf(Object v) {
        if (v instanceof Number num) return num.intValue();
        if (v instanceof String s && s.matches("-?\\d{1,6}")) return Integer.valueOf(s);
        return null;
    }

    static String label(Node n) {
        return n.label() == null || n.label().isBlank() ? NodeType.parse(n.type()).map(NodeType::label).orElse(n.id()) : n.label();
    }

    static boolean blank(Object v) {
        return v == null || (v instanceof String s && s.isBlank()) || (v instanceof Collection<?> c && c.isEmpty());
    }

    static UUID uuid(Object v) {
        try {
            return UUID.fromString(String.valueOf(v));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /** Convenience for tests. */
    public static Lookups lookups(Function<UUID, Optional<String>> connectors, Predicate<UUID> services) {
        return lookups(connectors, services, id -> false);
    }

    public static Lookups lookups(Function<UUID, Optional<String>> connectors, Predicate<UUID> services, Predicate<UUID> businesses) {
        return lookups(connectors, services, businesses, List::of);
    }

    public static Lookups lookups(Function<UUID, Optional<String>> connectors, Predicate<UUID> services, Predicate<UUID> businesses,
                                  java.util.function.Supplier<List<String>> allowedDomains) {
        return new Lookups() {
            public Optional<String> connectorType(UUID id) { return connectors.apply(id); }
            public boolean serviceExists(UUID id) { return services.test(id); }
            public boolean businessAccountExists(UUID id) { return businesses.test(id); }
            public List<String> allowedLinkDomains() { return allowedDomains.get(); }
        };
    }
}
