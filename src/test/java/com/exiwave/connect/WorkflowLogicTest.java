package com.exiwave.connect;

import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.ConnectEnums.OrgRole;
import com.exiwave.connect.workflow.Conditions;
import com.exiwave.connect.workflow.Templates;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.connect.workflow.WorkflowValidator;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

class WorkflowLogicTest {
    static Node n(String id, String type, Map<String, Object> cfg) { return new Node(id, type, id, null, cfg, null, null); }
    static Edge e(String s, String t, String port) { return new Edge(s + t, s, t, port); }
    static final WorkflowValidator.Lookups NONE = WorkflowValidator.lookups(id -> Optional.empty(), id -> false);

    static WorkflowValidator.Result validate(List<Node> nodes, List<Edge> edges) {
        return WorkflowValidator.validate(new WorkflowDefinition(nodes, edges), NONE, 5, 30_000);
    }

    static String messages(WorkflowValidator.Result r) {
        return r.issues().stream().map(WorkflowValidator.Issue::message).reduce("", (a, b) -> a + "|" + b);
    }

    @Test void validMinimalWorkflow() {
        var r = validate(List.of(n("t", "TRIGGER_MANUAL", Map.of()), n("x", "TRANSFORM", Map.of("set", Map.of("a", "1")))), List.of(e("t", "x", null)));
        assertThat(r.valid()).isTrue();
    }

    @Test void emptyAndMissingTrigger() {
        assertThat(validate(List.of(), List.of()).valid()).isFalse();
        assertThat(messages(validate(List.of(n("x", "TRANSFORM", Map.of())), List.of()))).contains("needs a trigger");
    }

    @Test void twoTriggersRejected() {
        assertThat(messages(validate(List.of(n("a", "TRIGGER_MANUAL", Map.of()), n("b", "TRIGGER_API", Map.of())), List.of()))).contains("Only one trigger");
    }

    @Test void loopsRejected() {
        var r = validate(List.of(n("t", "TRIGGER_MANUAL", Map.of()), n("a", "TRANSFORM", Map.of()), n("b", "TRANSFORM", Map.of())),
                List.of(e("t", "a", null), e("a", "b", null), e("b", "a", null)));
        assertThat(messages(r)).contains("loop");
    }

    @Test void wrongPortAndIncomingTriggerAndSelfLoop() {
        var r = validate(List.of(n("t", "TRIGGER_MANUAL", Map.of()), n("a", "TRANSFORM", Map.of())),
                List.of(e("t", "a", "true"), e("a", "t", null), e("a", "a", null)));
        assertThat(messages(r)).contains("has no 'true' output").contains("cannot have incoming").contains("cannot connect to itself");
    }

    @Test void unreachableNodesAndUnknownTypes() {
        var r = validate(List.of(n("t", "TRIGGER_MANUAL", Map.of()), n("x", "TRANSFORM", Map.of()), n("y", "RUN_SHELL", Map.of())), List.of());
        assertThat(messages(r)).contains("not connected to the trigger").contains("Unknown node type RUN_SHELL");
    }

    @Test void requiredConfigAndBounds() {
        Node sched = n("t", "TRIGGER_SCHEDULE", Map.of("intervalMinutes", 1));
        Node api = new Node("a", "CALL_API", "a", null, Map.of("method", "TRACE"), new WorkflowDefinition.Retry(9, 999_999), 10);
        var r = validate(List.of(sched, api), List.of(e("t", "a", null)));
        assertThat(messages(r)).contains("between 5 and 10080").contains("Connector is required").contains("unsupported value")
                .contains("Retry attempts").contains("Retry backoff").contains("Node timeout");
    }

    @Test void connectorTypeMustMatchField() {
        UUID id = UUID.randomUUID();
        var lookups = WorkflowValidator.lookups(x -> x.equals(id) ? Optional.of("SMTP_EMAIL") : Optional.empty(), x -> false);
        var r = WorkflowValidator.validate(new WorkflowDefinition(List.of(n("t", "TRIGGER_MANUAL", Map.of()),
                n("a", "CALL_API", Map.of("connectorId", id.toString(), "method", "GET"))), List.of(e("t", "a", null))), lookups, 5, 30_000);
        assertThat(messages(r)).contains("SMTP_EMAIL connector cannot be used here");
    }

    @Test void conditionsEvaluate() {
        Map<String, Object> ctx = Map.of("input", Map.of("income", "120000", "name", "Ravi Kumar", "tags", List.of("a", "b"), "flag", true));
        assertThat(Conditions.evaluate(List.of(Map.of("field", "input.income", "op", "LT", "value", 250000)), "ALL", ctx)).isTrue();
        assertThat(Conditions.evaluate(List.of(Map.of("field", "input.income", "op", "GT", "value", "250000")), "ALL", ctx)).isFalse();
        assertThat(Conditions.evaluate(List.of(Map.of("field", "{{input.name}}", "op", "CONTAINS", "value", "kumar")), "ALL", ctx)).isTrue();
        assertThat(Conditions.evaluate(List.of(Map.of("field", "input.tags", "op", "CONTAINS", "value", "b")), "ALL", ctx)).isTrue();
        assertThat(Conditions.evaluate(List.of(Map.of("field", "input.missing", "op", "EXISTS")), "ALL", ctx)).isFalse();
        assertThat(Conditions.evaluate(List.of(Map.of("field", "input.missing", "op", "NOT_EXISTS")), "ALL", ctx)).isTrue();
        assertThat(Conditions.evaluate(List.of(Map.of("field", "input.missing", "op", "LT", "value", 5)), "ALL", ctx)).isFalse();
        assertThat(Conditions.evaluate(List.of(Map.of("field", "input.flag", "op", "EQ", "value", "true")), "ALL", ctx)).isTrue();
        assertThat(Conditions.evaluate(List.of(Map.of("field", "input.income", "op", "EQ", "value", 1), Map.of("field", "input.flag", "op", "EQ", "value", true)), "ANY", ctx)).isTrue();
        assertThat(Conditions.evaluate(List.of(), "ALL", ctx)).isFalse();
    }

    @Test void validateRules_andReDoSGuard() {
        Map<String, Object> ctx = Map.of("input", Map.of("pin", "52001", "aadhaar", "12a4", "evil", "a".repeat(40) + "!"));
        assertThat(Conditions.validate(List.of(Map.of("field", "input.pin", "required", true, "pattern", "\\d{6}")), ctx)).containsExactly("pin has an invalid format");
        assertThat(Conditions.validate(List.of(Map.of("field", "input.name", "required", true)), ctx)).containsExactly("name is required");
        assertThat(Conditions.validate(List.of(Map.of("field", "input.aadhaar", "maxLength", 3)), ctx)).containsExactly("aadhaar is too long");
        long t0 = System.currentTimeMillis();
        assertThat(Conditions.validate(List.of(Map.of("field", "input.evil", "pattern", "(a+)+$")), ctx)).isNotEmpty();
        assertThat(System.currentTimeMillis() - t0).isLessThan(5_000);
    }

    @Test void templatesResolveSafely() {
        Map<String, Object> ctx = new HashMap<>(Map.of("input", Map.of("a", Map.of("b", 5.0), "list", List.of(Map.of("x", "first"))), "vars", Map.of("v", "hi")));
        assertThat(Templates.resolve("{{input.a.b}}", ctx)).isEqualTo(5.0);
        assertThat(Templates.interpolate("n={{input.a.b}} {{vars.v}} {{input.list.0.x}} {{missing.x}}", ctx)).isEqualTo("n=5 hi first ");
        assertThat(Templates.interpolate("{{ T(java.lang.Runtime).getRuntime() }}", ctx)).isEqualTo("{{ T(java.lang.Runtime).getRuntime() }}");
        assertThat(Templates.resolve(Map.of("k", List.of("{{vars.v}}")), ctx)).isEqualTo(Map.of("k", List.of("hi")));
    }

    @Test void permissionMatrix() {
        assertThat(Permission.of(OrgRole.VIEWER)).doesNotContain(Permission.WORKFLOW_EDIT, Permission.WORKFLOW_RUN, Permission.MEMBERS_MANAGE);
        assertThat(Permission.of(OrgRole.OPERATOR)).contains(Permission.WORKFLOW_RUN, Permission.EXECUTION_MANAGE).doesNotContain(Permission.WORKFLOW_EDIT);
        assertThat(Permission.of(OrgRole.BUILDER)).contains(Permission.WORKFLOW_EDIT).doesNotContain(Permission.WORKFLOW_PUBLISH, Permission.CONNECTOR_MANAGE, Permission.APIKEY_MANAGE);
        assertThat(Permission.of(OrgRole.ORG_ADMIN)).containsAll(EnumSet.allOf(Permission.class));
        assertThat(Permission.platformAdmin()).doesNotContain(Permission.WORKFLOW_EDIT, Permission.CONNECTOR_MANAGE, Permission.MEMBERS_MANAGE);
    }
}
