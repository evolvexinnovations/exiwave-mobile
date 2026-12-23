package com.exiwave.connect.conversation;

import com.exiwave.connect.conversation.ConversationEngine.*;
import com.exiwave.connect.engine.NodeHandlers;
import com.exiwave.connect.engine.NodeHandlers.NodeResult;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** 23 Dec (workflow audit): Photo / File and Payment Link in chats, and pausing before outside calls. */
class ChatSteps1223Test {
    static Node n(String id, String type, Map<String, Object> cfg) { return new Node(id, type, id, null, cfg, null, null); }
    static Edge e(String from, String to, String port) { return new Edge(from + "-" + to, from, to, port); }
    static final String PHOTO = "https://api.exiwave.org/api/v1/public/catalog/images/0f8a2c1e-1111-4222-8333-944455556666";

    static class Fx extends ConversationEngineTest.Fx {
        boolean defer;
        @Override public NodeResult run(Node node, NodeType type, Map<String, Object> ctx, Map<String, Object> vars) {
            if (type == NodeType.PAYMENT_LINK) return new NodeResult("out", Map.of("id", "plink_1", "url", "https://rzp.io/i/x1", "amount", "₹499", "description", "Order A-17"));
            return new NodeResult("out", Map.of("body", Map.of("balance", "Rs 5")));
        }
        @Override public String link(String url) { return url.startsWith("https://shop.example/") ? url : null; }
        @Override public boolean defer(Node node, NodeType type) { return defer && type.remote(); }
    }

    @Test
    void photoCard_showsOnlyExiWavePhotos_andAllowedLinks() {
        WorkflowDefinition def = new WorkflowDefinition(List.of(n("g", "TRIGGER_GREETING", Map.of()),
                n("m", "SEND_MEDIA", Map.of("imageUrl", PHOTO, "title", "Our menu", "caption", "Today's specials", "link", "https://shop.example/menu.pdf")),
                n("m2", "SEND_MEDIA", Map.of("imageUrl", "https://tracker.example/pixel.png", "title", "x", "link", "https://evil.example/a"))),
                List.of(e("g", "m", "out"), e("m", "m2", "out")));
        Turn t = new ConversationEngine(def, new Fx(), Map.of(), Map.of()).start(Map.of("text", "hi"));
        @SuppressWarnings("unchecked") Map<String, Object> card = (Map<String, Object>) t.replies().get(0).get("bcard");
        assertThat(card).containsEntry("name", "Our menu").containsEntry("imageUrl", PHOTO).containsEntry("url", "https://shop.example/menu.pdf").containsEntry("description", "Today's specials");
        @SuppressWarnings("unchecked") Map<String, Object> other = (Map<String, Object>) t.replies().get(1).get("bcard");
        assertThat(other).doesNotContainKeys("imageUrl", "url");   // another server's photo or a disallowed link is left out
    }

    @Test
    void paymentLink_reachesTheCustomerAsAPayButton() {
        WorkflowDefinition def = new WorkflowDefinition(List.of(n("g", "TRIGGER_GREETING", Map.of()), n("pay", "PAYMENT_LINK", Map.of()),
                n("ok", "SEND_TEXT", Map.of("text", "Tap the button to pay {{nodes.pay.output.amount}}"))), List.of(e("g", "pay", "out"), e("pay", "ok", "out")));
        Turn t = new ConversationEngine(def, new Fx(), Map.of(), Map.of()).start(Map.of("text", "hi"));
        @SuppressWarnings("unchecked") Map<String, Object> card = (Map<String, Object>) t.replies().get(0).get("bcard");
        assertThat(card).containsEntry("name", "Pay ₹499").containsEntry("url", "https://rzp.io/i/x1");
        assertThat(String.valueOf(card.get("description"))).contains("Order A-17").contains("never ask for card details");
        assertThat(t.replies().get(1).get("text")).isEqualTo("Tap the button to pay ₹499");
    }

    @Test
    void liveTurnPausesBeforeAnOutsideCall_andContinuesWithItsResult() {
        WorkflowDefinition def = new WorkflowDefinition(List.of(n("g", "TRIGGER_GREETING", Map.of()), n("a", "SEND_TEXT", Map.of("text", "Checking…")),
                n("api", "CALL_API", Map.of("method", "GET")), n("b", "SEND_TEXT", Map.of("text", "Balance {{nodes.api.output.body.balance}}"))),
                List.of(e("g", "a", "out"), e("a", "api", "out"), e("api", "b", "out")));
        Fx fx = new Fx();
        fx.defer = true;
        ConversationEngine eng = new ConversationEngine(def, fx, Map.of(), Map.of());
        Turn first = eng.start(Map.of("text", "hi"));
        assertThat(first.state().status()).isEqualTo(Status.CALLING);
        assertThat(first.state().waitingNode()).isEqualTo("api");
        assertThat(first.replies()).hasSize(1);   // "Checking…" goes out before the call
        Turn rest = eng.afterCall(first.state(), new NodeResult("out", Map.of("body", Map.of("balance", "Rs 7"))), null, 12);
        assertThat(rest.replies().get(0).get("text")).isEqualTo("Balance Rs 7");
        assertThat(rest.state().status()).isEqualTo(Status.ENDED);
        // a failed call with no error branch ends politely
        Turn failed = eng.afterCall(first.state(), null, new com.exiwave.connect.engine.NodeFailure("API_ERROR", "down", false), 5);
        assertThat(failed.state().status()).isEqualTo(Status.FAILED);
    }

    @Test
    void rupees() {
        assertThat(NodeHandlers.rupeesToPaise("₹1,299.50")).isEqualTo(129950L);
        assertThat(NodeHandlers.rupeesToPaise("499")).isEqualTo(49900L);
        assertThat(NodeHandlers.rupeesToPaise("Rs. 5")).isEqualTo(500L);
        assertThat(NodeHandlers.rupeesToPaise("abc")).isNull();
        assertThat(NodeHandlers.rupeesToPaise("1.234")).isNull();
    }
}
