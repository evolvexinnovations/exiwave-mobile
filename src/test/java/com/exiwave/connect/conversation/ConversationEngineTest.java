package com.exiwave.connect.conversation;

import com.exiwave.connect.conversation.ConversationEngine.*;
import com.exiwave.connect.engine.NodeFailure;
import com.exiwave.connect.engine.NodeHandlers.NodeResult;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.connect.workflow.WorkflowValidator;
import org.junit.jupiter.api.Test;

import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

class ConversationEngineTest {
    static final String BIZ = UUID.randomUUID().toString();

    static Node n(String id, String type, Map<String, Object> cfg) { return new Node(id, type, id, null, cfg, null, null); }
    static Edge e(String from, String to, String port) { return new Edge(from + "-" + to, from, to, port); }
    static Map<String, Object> opt(String id, String label) { return Map.of("id", id, "label", label); }

    /** The retail welcome flow from the brief: Hi → welcome → menu → shop / track / support. */
    static WorkflowDefinition retail() {
        return new WorkflowDefinition(List.of(
                n("greet", "TRIGGER_GREETING", Map.of("businessAccountId", BIZ, "entry", true)),
                n("welcome", "SEND_TEXT", Map.of("text", "Welcome to {{business.name}}!")),
                n("menu", "SERVICE_MENU", Map.of("title", "What would you like to do?", "options", List.of(opt("shop", "Shop Products"), opt("track", "Track My Order"), opt("support", "Contact Support")))),
                n("plist", "PRODUCT_LIST", Map.of("title", "Our bestsellers", "category", "Men")),
                n("details", "PRODUCT_DETAILS", Map.of("showLink", true)),
                n("bye", "END_CONVERSATION", Map.of("text", "Anything else?", "offerMenu", true)),
                n("ask", "USER_INPUT", Map.of("prompt", "Please send your order number.", "variable", "orderNumber", "inputType", "NUMBER")),
                n("lookup", "SEND_TEXT", Map.of("text", "Checking order {{vars.orderNumber}}…")),
                n("end2", "END_CONVERSATION", Map.of()),
                n("confirm", "CONFIRMATION", Map.of("text", "Talk to a person?")),
                n("handoff", "HANDOFF", Map.of("title", "Chat with {{customer.name}}")),
                n("fb", "FALLBACK", Map.of())),
                List.of(e("greet", "welcome", "out"), e("welcome", "menu", "out"), e("menu", "plist", "shop"), e("plist", "details", "selected"),
                        e("details", "bye", "out"), e("menu", "ask", "track"), e("ask", "lookup", "out"), e("lookup", "end2", "out"), e("ask", "fb", "invalid"),
                        e("menu", "confirm", "support"), e("confirm", "handoff", "yes"), e("confirm", "end2", "no"), e("menu", "fb", "other")));
    }

    static class Fx implements Effects {
        final AtomicInteger tokens = new AtomicInteger();
        final List<String> handoffs = new ArrayList<>();
        List<Map<String, Object>> items = List.of(
                Map.of("id", "i1", "name", "Linen Shirt", "price", "1499.00", "currency", "INR", "url", "https://shop.example/p/1", "availability", "AVAILABLE"),
                Map.of("id", "i2", "name", "Denim Jacket", "price", "3299.00", "currency", "INR", "availability", "OUT_OF_STOCK"));
        public NodeResult run(Node node, NodeType type, Map<String, Object> ctx, Map<String, Object> vars) {
            if (type == NodeType.CALL_API) throw new NodeFailure("API_ERROR", "down", true);
            return new NodeResult("out", Map.of());
        }
        public List<Map<String, Object>> catalog(String category, String type, int limit) { return items.subList(0, Math.min(limit, items.size())); }
        public Map<String, Object> catalogItem(String id) { return items.stream().filter(i -> i.get("id").equals(id)).findFirst().orElse(null); }
        public Map<String, Object> handoff(Node node, String title, String priority, Map<String, Object> ctx) { handoffs.add(title); return Map.of("taskId", "task-1"); }
        public String token() { return "t" + tokens.incrementAndGet(); }
    }

    static ConversationEngine engine(WorkflowDefinition d, Fx fx) { return new ConversationEngine(d, fx, Map.of("userId", "c1", "name", "Asha"), Map.of("name", "Fashion Hub")); }

    @SuppressWarnings("unchecked")
    static Map<String, Object> payload(Map<String, Object> body) { return (Map<String, Object>) body.get(String.valueOf(body.get("kind"))); }

    @Test
    void retailFlowValidatesWithoutErrors() {
        var r = WorkflowValidator.validate(retail(), WorkflowValidator.lookups(id -> Optional.empty(), id -> false, id -> id.toString().equals(BIZ)), 3, 10000);
        assertThat(r.issues().stream().filter(i -> i.severity().equals("ERROR")).toList()).isEmpty();
    }

    @Test
    void hiShowsTheWelcomeAndMenu_thenAProductPickShowsItsCard() {
        Fx fx = new Fx();
        ConversationEngine eng = engine(retail(), fx);
        Turn t1 = eng.start(Map.of("text", "Hi"));
        assertThat(t1.replies()).hasSize(2);
        assertThat(t1.replies().get(0).get("text")).isEqualTo("Welcome to Fashion Hub!");
        Map<String, Object> menu = t1.replies().get(1);
        assertThat(menu.get("kind")).isEqualTo("bmenu");
        assertThat((String) menu.get("text")).contains("1. Shop Products").contains("3. Contact Support");
        assertThat(t1.state().status()).isEqualTo(Status.WAITING);
        assertThat(t1.state().waitingNode()).isEqualTo("menu");
        String token = t1.state().token();
        assertThat(payload(menu).get("token")).isEqualTo(token);

        Turn t2 = eng.resume(t1.state(), Inbound.choice("shop", token));
        assertThat(t2.replies()).hasSize(1);
        assertThat(t2.replies().get(0).get("kind")).isEqualTo("bproducts");
        assertThat((String) t2.replies().get(0).get("text")).contains("1. Linen Shirt — INR 1499.00");

        Turn t3 = eng.resume(t2.state(), Inbound.text("1"));   // typing the number works too
        assertThat(t3.replies().get(0).get("kind")).isEqualTo("bcard");
        assertThat(payload(t3.replies().get(0)).get("url")).isEqualTo("https://shop.example/p/1");
        assertThat(t3.state().vars().get("selectedItem")).isEqualTo(fx.items.get(0));
        Map<String, Object> end = t3.replies().get(1);
        assertThat(end.get("kind")).isEqualTo("bbuttons");
        assertThat(t3.state().status()).isEqualTo(Status.ENDED);
        // Main menu on the closing buttons is a restart, not an answer
        assertThat(eng.resume(new State(Status.WAITING, "menu", "x", 0, Map.of(), Map.of(), Map.of(), 0, null, null), Inbound.choice(ConversationEngine.MAIN_MENU, null)).state().status())
                .isEqualTo(Status.RESTART);
    }

    @Test
    void typedLabelsNumbersAndInvalidRepliesAreHandled_thenOtherAfterTwoMisses() {
        Fx fx = new Fx();
        ConversationEngine eng = engine(retail(), fx);
        State s = eng.start(Map.of("text", "hi")).state();
        Turn miss = eng.resume(s, Inbound.text("what?"));
        assertThat(miss.replies().get(0).get("text")).isEqualTo("Please choose one of the options below.");
        assertThat(miss.state().waitingNode()).isEqualTo("menu");
        assertThat(miss.state().token()).isNotEqualTo(s.token());       // re-issued with a fresh token
        Turn second = eng.resume(miss.state(), Inbound.text("still no idea"));
        assertThat(second.state().status()).isEqualTo(Status.ENDED);    // took 'other' → fallback
        assertThat((String) second.replies().get(0).get("text")).contains("didn't understand");
        // label match, case-insensitive
        Turn byLabel = eng.resume(eng.start(Map.of("text", "hi")).state(), Inbound.text("  track my ORDER "));
        assertThat(byLabel.state().waitingNode()).isEqualTo("ask");
    }

    @Test
    void staleSelectionsReShowTheCurrentMenuInsteadOfActing() {
        Fx fx = new Fx();
        ConversationEngine eng = engine(retail(), fx);
        State s = eng.start(Map.of("text", "hi")).state();
        Turn stale = eng.resume(s, Inbound.choice("shop", "old-token"));
        assertThat(stale.replies().get(0).get("text")).isEqualTo("That menu has expired — here are the current options.");
        assertThat(stale.state().waitingNode()).isEqualTo("menu");
        assertThat(stale.state().attempts()).isZero();
        assertThat(eng.resume(stale.state(), Inbound.choice("shop", stale.state().token())).replies().get(0).get("kind")).isEqualTo("bproducts");
    }

    @Test
    void questionsValidateTheAnswerAndStoreIt() {
        Fx fx = new Fx();
        ConversationEngine eng = engine(retail(), fx);
        State s = eng.resume(eng.start(Map.of("text", "hi")).state(), Inbound.choice("track", null)).state();
        // a null token on a choice is the client not sending one: accepted (only a DIFFERENT token is stale)
        assertThat(s.waitingNode()).isEqualTo("ask");
        Turn bad = eng.resume(s, Inbound.text("abc"));
        assertThat(bad.replies().get(0).get("text")).isEqualTo("Please send a number.");
        Turn ok = eng.resume(bad.state(), Inbound.text("12345"));
        assertThat(ok.state().vars().get("orderNumber")).isEqualTo("12345");
        assertThat(ok.replies().get(0).get("text")).isEqualTo("Checking order 12345…");
        assertThat(ok.state().status()).isEqualTo(Status.ENDED);
        // two bad answers → 'invalid' branch (fallback)
        State s2 = eng.resume(eng.start(Map.of("text", "hi")).state(), Inbound.text("2")).state();
        Turn fb = eng.resume(eng.resume(s2, Inbound.text("x")).state(), Inbound.text("y"));
        assertThat(fb.state().status()).isEqualTo(Status.ENDED);
        assertThat(fb.trace().stream().anyMatch(t -> "invalid".equals(t.port()))).isTrue();
    }

    @Test
    void confirmationAcceptsLocalYesWords_andHandoffOpensATask() {
        Fx fx = new Fx();
        ConversationEngine eng = engine(retail(), fx);
        State s = eng.resume(eng.start(Map.of("text", "hi")).state(), Inbound.text("3")).state();
        assertThat(s.waitingNode()).isEqualTo("confirm");
        Turn yes = eng.resume(s, Inbound.text("haan"));
        assertThat(yes.state().status()).isEqualTo(Status.HANDOFF);
        assertThat(fx.handoffs).containsExactly("Chat with Asha");
        assertThat((String) yes.replies().get(0).get("text")).contains("member of our team");
    }

    @Test
    void anEmptyCatalogTakesOther_andFailingActionsUseTheErrorBranchOrEndSafely() {
        Fx fx = new Fx();
        fx.items = List.of();
        ConversationEngine eng = engine(retail(), fx);
        Turn t = eng.resume(eng.start(Map.of("text", "hi")).state(), Inbound.text("1"));
        assertThat(t.replies().get(0).get("text")).isEqualTo("Sorry, there is nothing to show here right now.");
        assertThat(t.state().status()).isEqualTo(Status.ENDED);

        WorkflowDefinition api = new WorkflowDefinition(List.of(n("g", "TRIGGER_GREETING", Map.of("businessAccountId", BIZ)), n("api", "CALL_API", Map.of()),
                n("ok", "SEND_TEXT", Map.of("text", "done"))), List.of(e("g", "api", "out"), e("api", "ok", "out")));
        Turn failed = engine(api, fx).start(Map.of());
        assertThat(failed.state().status()).isEqualTo(Status.FAILED);
        assertThat(failed.replies().get(0).get("text")).isEqualTo("Sorry, something went wrong. Please try again later.");
    }

    @Test
    void triggerMatchingIsStrictAboutGreetings() {
        for (String yes : List.of("Hi", "hello!!", "  HEY  ", "hi there", "Hiiii", "Good morning", "namaste 🙏", "hello team"))
            assertThat(TriggerMatcher.isGreeting(yes, null)).as(yes).isTrue();
        for (String no : List.of("hi, where is my order 123?", "hello I want a refund", "history", "high", "", "hi hi hi hi"))
            assertThat(TriggerMatcher.isGreeting(no, null)).as(no).isFalse();
        assertThat(TriggerMatcher.isGreeting("vanakkam", List.of("Vanakkam"))).isTrue();
        assertThat(TriggerMatcher.isGreeting("hello", List.of("namaste"))).isFalse();   // configured list replaces the defaults
        assertThat(TriggerMatcher.keyword("Where is my ORDER?", List.of("order"), "WHOLE_WORD")).isEqualTo("order");
        assertThat(TriggerMatcher.keyword("disorder", List.of("order"), "WHOLE_WORD")).isNull();
        assertThat(TriggerMatcher.keyword("track 123", List.of("track"), "STARTS_WITH")).isEqualTo("track");
        assertThat(TriggerMatcher.keyword("please track", List.of("track"), "STARTS_WITH")).isNull();
        assertThat(TriggerMatcher.keyword("offers", List.of("offers"), "EXACT")).isEqualTo("offers");
        assertThat(TriggerMatcher.keyword("new offers", List.of("offers"), "EXACT")).isNull();
        assertThat(TriggerMatcher.isMenuCommand(" Menu ")).isTrue();
        assertThat(TriggerMatcher.normalize("నమస్కారం!")).isEqualTo("నమస్కారం");
    }

    @Test
    void validatorRulesForChatFlows() {
        var lookups = WorkflowValidator.lookups(id -> Optional.empty(), id -> false, id -> id.toString().equals(BIZ));
        // chat step under a non-chat trigger
        var r1 = WorkflowValidator.validate(new WorkflowDefinition(List.of(n("m", "TRIGGER_MANUAL", Map.of()), n("t", "SEND_TEXT", Map.of("text", "x"))),
                List.of(e("m", "t", "out"))), lookups, 3, 10000);
        assertThat(r1.issues()).anyMatch(i -> i.message().contains("chat step"));
        // bad options, reserved ids, secret-like variable, unknown business, port that does not exist, two paths from one port
        var r2 = WorkflowValidator.validate(new WorkflowDefinition(List.of(
                n("g", "TRIGGER_GREETING", Map.of("businessAccountId", UUID.randomUUID().toString())),
                n("menu", "SERVICE_MENU", Map.of("title", "x", "options", List.of(opt("A B", "x"), opt("other", "y"), opt("a", ""), opt("a", "z")))),
                n("btn", "BUTTON_MENU", Map.of("text", "x", "buttons", List.of(opt("a", "1"), opt("b", "2"), opt("c", "3"), opt("d", "4")))),
                n("ask", "USER_INPUT", Map.of("prompt", "PIN?", "variable", "upiPin")),
                n("t1", "SEND_TEXT", Map.of("text", "x")), n("t2", "SEND_TEXT", Map.of("text", "y"))),
                List.of(e("g", "menu", "out"), e("menu", "btn", "a"), e("btn", "ask", "a"), e("ask", "t1", "out"), e("ask", "t2", "out"), e("t1", "t2", "nope"))), lookups, 3, 10000);
        List<String> msgs = r2.issues().stream().filter(i -> i.severity().equals("ERROR")).map(WorkflowValidator.Issue::message).toList();
        assertThat(msgs).anyMatch(m -> m.contains("business account does not exist"));
        assertThat(msgs).anyMatch(m -> m.contains("option id 'A B'"));
        assertThat(msgs).anyMatch(m -> m.contains("'other' is reserved"));
        assertThat(msgs).anyMatch(m -> m.contains("used twice"));
        assertThat(msgs).anyMatch(m -> m.contains("needs a label"));
        assertThat(msgs).anyMatch(m -> m.contains("at most 3"));
        assertThat(msgs).anyMatch(m -> m.contains("never collect passwords"));
        assertThat(msgs).anyMatch(m -> m.contains("has no 'nope' output"));
        assertThat(msgs).anyMatch(m -> m.contains("each output connects to one step"));
        // legitimate names are not mistaken for secrets
        var r3 = WorkflowValidator.validate(new WorkflowDefinition(List.of(n("g", "TRIGGER_GREETING", Map.of("businessAccountId", BIZ)),
                n("ask", "USER_INPUT", Map.of("prompt", "Pincode?", "variable", "pincode")), n("ask2", "USER_INPUT", Map.of("prompt", "Company?", "variable", "companyName"))),
                List.of(e("g", "ask", "out"), e("ask", "ask2", "out"))), lookups, 3, 10000);
        assertThat(r3.issues()).noneMatch(i -> i.message().contains("never collect"));
    }
}
