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
    public static final int MAX_NODES = 100;
    public static final int MAX_EDGES = 300;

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
    }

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
        if (triggers.size() > 1) out.add(Issue.error(null, "Only one trigger is allowed per workflow."));

        Map<String, List<Edge>> outgoing = new HashMap<>();
        Set<String> seen = new HashSet<>();
        for (Edge e : def.edges()) {
            Node s = byId.get(e.source()), t = byId.get(e.target());
            if (s == null || t == null) { out.add(Issue.error(e.source(), "A connection points to a missing node.")); continue; }
            if (e.source().equals(e.target())) { out.add(Issue.error(e.source(), "A node cannot connect to itself.")); continue; }
            NodeType st = NodeType.parse(s.type()).orElse(null), tt = NodeType.parse(t.type()).orElse(null);
            if (tt != null && tt.isTrigger()) out.add(Issue.error(t.id(), "A trigger cannot have incoming connections."));
            if (st != null && !st.ports().contains(e.port())) out.add(Issue.error(s.id(), "\"" + st.label() + "\" has no '" + e.port() + "' output."));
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
        return new Result(out);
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
            Object v = c.get("intervalMinutes");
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
        if (n.retry() != null) {
            if (n.retry().maxAttempts() < 1 || n.retry().maxAttempts() > maxAttempts) out.add(Issue.error(n.id(), "Retry attempts must be between 1 and " + maxAttempts + "."));
            if (n.retry().backoffMs() < 0 || n.retry().backoffMs() > maxBackoff) out.add(Issue.error(n.id(), "Retry backoff must be at most " + maxBackoff + " ms."));
        }
        if (n.timeoutMs() != null && (n.timeoutMs() < 1000 || n.timeoutMs() > 60000)) out.add(Issue.error(n.id(), "Node timeout must be between 1000 and 60000 ms."));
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
        return new Lookups() {
            public Optional<String> connectorType(UUID id) { return connectors.apply(id); }
            public boolean serviceExists(UUID id) { return services.test(id); }
        };
    }
}
