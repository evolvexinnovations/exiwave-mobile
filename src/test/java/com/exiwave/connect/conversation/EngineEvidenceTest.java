package com.exiwave.connect.conversation;

import com.exiwave.connect.conversation.ConversationEngine.*;
import com.exiwave.connect.engine.NodeHandlers.NodeResult;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import org.junit.jupiter.api.Test;

import java.util.*;

import static com.exiwave.connect.conversation.ConversationEngineTest.*;
import static org.assertj.core.api.Assertions.assertThat;

/** Phase 1 evidence: how the chat engine behaves on joins and long runs of steps between pauses. */
class EngineEvidenceTest {

    /** Counts how often each action step really ran. */
    static class CountingFx extends Fx {
        final Map<String, Integer> runs = new HashMap<>();
        @Override public NodeResult run(Node node, NodeType type, Map<String, Object> ctx, Map<String, Object> vars) {
            runs.merge(node.id(), 1, Integer::sum);
            return new NodeResult(type == NodeType.CONDITION ? "true" : "out", Map.of());
        }
    }

    /** Chat flows follow one path: the validator refuses a step output that fans out to two steps (no silent half-run). */
    @Test
    void chatFanOutIsRefusedOnPublish() {
        WorkflowDefinition d = new WorkflowDefinition(List.of(
                n("greet", "TRIGGER_GREETING", Map.of("businessAccountId", BIZ, "entry", true)),
                n("a", "TRANSFORM", Map.of()), n("b", "TRANSFORM", Map.of()), n("end", "END_CONVERSATION", Map.of())),
                List.of(e("greet", "a", "out"), e("greet", "b", "out"), e("a", "end", "out"), e("b", "end", "out")));
        var r = com.exiwave.connect.workflow.WorkflowValidator.validate(d,
                com.exiwave.connect.workflow.WorkflowValidator.lookups(id -> Optional.empty(), id -> false, id -> id.toString().equals(BIZ)), 3, 10000);
        assertThat(r.issues()).anyMatch(i -> i.severity().equals("ERROR") && i.message().contains("one step"));
    }

    static WorkflowDefinition chain(int steps) {
        List<Node> nodes = new ArrayList<>();
        List<Edge> edges = new ArrayList<>();
        nodes.add(n("greet", "TRIGGER_GREETING", Map.of("businessAccountId", BIZ, "entry", true)));
        String prev = "greet";
        for (int i = 0; i < steps; i++) { nodes.add(n("s" + i, "TRANSFORM", Map.of())); edges.add(e(prev, "s" + i, "out")); prev = "s" + i; }
        nodes.add(n("end", "END_CONVERSATION", Map.of("text", "Finished")));
        edges.add(e(prev, "end", "out"));
        return new WorkflowDefinition(nodes, edges);
    }

    /** 490 automatic steps (the workflow size cap is 500) run in one turn. */
    @Test
    void theLargestAllowedRunOfStepsCompletes() {
        Turn t = engine(chain(490), new CountingFx()).start(Map.of("text", "Hi"));
        assertThat(t.state().status()).isEqualTo(Status.ENDED);
        assertThat(t.replies()).extracting(r -> r.get("text")).contains("Finished");
    }

    /** Slow steps: the turn stops at its time budget, and the history says which step and why. */
    @Test
    void aTurnStopsAtItsTimeBudgetWithAClearReason() {
        CountingFx slow = new CountingFx() {
            @Override public NodeResult run(Node node, NodeType type, Map<String, Object> ctx, Map<String, Object> vars) {
                try { Thread.sleep(30); } catch (InterruptedException e) { throw new RuntimeException(e); }
                return super.run(node, type, ctx, vars);
            }
        };
        ConversationEngine eng = engine(chain(20), slow).turnBudget(java.time.Duration.ofMillis(100));
        Turn t = eng.start(Map.of("text", "Hi"));
        assertThat(t.state().status()).isEqualTo(Status.FAILED);
        assertThat(eng.failure().code()).isEqualTo("TURN_TIME_BUDGET");
        assertThat(eng.failure().message()).contains("took longer than").contains("Call API");
        assertThat(slow.runs.size()).isBetween(2, 6);
    }

    /** A failing step with no error branch: the failure names the step and the cause; timings are recorded. */
    @Test
    void aFailedStepIsNamedInTheFailure() {
        WorkflowDefinition d = new WorkflowDefinition(List.of(
                n("greet", "TRIGGER_GREETING", Map.of("businessAccountId", BIZ, "entry", true)),
                new Node("api", "CALL_API", "Check stock", null, Map.of(), null, null), n("end", "END_CONVERSATION", Map.of())),
                List.of(e("greet", "api", "out"), e("api", "end", "out")));
        ConversationEngine eng = engine(d, new Fx());
        Turn t = eng.start(Map.of("text", "Hi"));
        assertThat(t.state().status()).isEqualTo(Status.FAILED);
        assertThat(eng.failure().code()).isEqualTo("API_ERROR");
        assertThat(eng.failure().nodeId()).isEqualTo("api");
        assertThat(eng.failure().message()).contains("Check stock").contains("down").contains("no error branch");
        assertThat(t.trace()).anyMatch(tr -> "api".equals(tr.nodeId()) && "API_ERROR".equals(tr.code()) && tr.ms() >= 0);
    }

    /** A legitimate straight run of 70 automatic steps (no loops, validator accepts it) — used to end with "something went wrong" at 60. */
    @Test
    void aLongRunOfAutomaticStepsCompletes() {
        Turn t = engine(chain(70), new CountingFx()).start(Map.of("text", "Hi"));
        assertThat(t.state().status()).isEqualTo(Status.ENDED);
        assertThat(t.replies()).extracting(r -> r.get("text")).contains("Finished");
    }

    /** Seven outside calls in a row before the customer hears back: the builder warns (a warning, it can still publish). */
    @Test
    void manyOutsideCallsBeforeAReplyAreFlagged() {
        List<Node> nodes = new ArrayList<>();
        List<Edge> edges = new ArrayList<>();
        nodes.add(n("greet", "TRIGGER_GREETING", Map.of("businessAccountId", BIZ, "entry", true)));
        String prev = "greet";
        for (int i = 0; i < 7; i++) { nodes.add(n("c" + i, "SEND_EMAIL", Map.of())); edges.add(e(prev, "c" + i, "out")); prev = "c" + i; }
        nodes.add(n("end", "END_CONVERSATION", Map.of()));
        edges.add(e(prev, "end", "out"));
        var lookups = com.exiwave.connect.workflow.WorkflowValidator.lookups(id -> Optional.empty(), id -> false, id -> id.toString().equals(BIZ));
        var r = com.exiwave.connect.workflow.WorkflowValidator.validate(new WorkflowDefinition(nodes, edges), lookups, 3, 10000);
        assertThat(r.issues()).anyMatch(i -> i.severity().equals("WARNING") && i.message().contains("7 steps call outside systems"));
        // three calls: no warning
        var small = com.exiwave.connect.workflow.WorkflowValidator.validate(chain(3), lookups, 3, 10000);
        assertThat(small.issues()).noneMatch(i -> i.message().contains("call outside systems"));
    }
}
