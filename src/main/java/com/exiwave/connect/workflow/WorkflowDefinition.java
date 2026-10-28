package com.exiwave.connect.workflow;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The persisted shape of a workflow graph (identical to what the React Flow editor saves).
 * Edges carry the output port ({@code sourceHandle}) they leave from: {@code out} (default),
 * {@code error}, {@code true}/{@code false} (CONDITION) or {@code valid}/{@code invalid} (VALIDATE).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
@JsonInclude(JsonInclude.Include.NON_NULL)
public record WorkflowDefinition(List<Node> nodes, List<Edge> edges) {
    public WorkflowDefinition {
        nodes = nodes == null ? new ArrayList<>() : nodes;
        edges = edges == null ? new ArrayList<>() : edges;
    }

    public static WorkflowDefinition empty() { return new WorkflowDefinition(List.of(), List.of()); }

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Node(String id, String type, String label, Position position, Map<String, Object> config, Retry retry, Integer timeoutMs) {
        public Map<String, Object> cfg() { return config == null ? Map.of() : config; }
    }

    public record Position(double x, double y) {}

    /** Per-node retry policy (bounded by exiwave.connect.engine.*). Only transient failures are retried. */
    public record Retry(int maxAttempts, long backoffMs) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Edge(String id, String source, String target, String sourceHandle) {
        public String port() { return sourceHandle == null || sourceHandle.isBlank() ? "out" : sourceHandle; }
    }

    public Node trigger() {
        return nodes.stream().filter(n -> NodeType.parse(n.type()).map(NodeType::isTrigger).orElse(false)).findFirst().orElse(null);
    }

    public Node node(String id) {
        return nodes.stream().filter(n -> n.id().equals(id)).findFirst().orElse(null);
    }
}
