package com.exiwave.connect;

import com.exiwave.connect.domain.ConnectEnums.Industry;
import com.exiwave.connect.pricing.PricingService;
import com.exiwave.connect.trust.FraudChecks;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.connect.workflow.WorkflowValidator;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins the money, registration and limit rules that mutation testing (4 Nov 2026) showed could be broken without any test
 * noticing: registration-number formats, GSTIN state codes, domain matching, the no-domain route, how steps are billed,
 * rupee formatting, and the validator's size limits.
 */
class RulesPinningTest {
    static final UUID BIZ = UUID.randomUUID();

    static String gstin(String state, String body) {   // body = 10 chars PAN + entity char, e.g. "AAPFU0939F1"
        String chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", g = state + body + "Z";
        int sum = 0;
        for (int i = 0; i < 14; i++) { int v = chars.indexOf(g.charAt(i)) * (i % 2 == 0 ? 1 : 2); sum += v / 36 + v % 36; }
        return g + chars.charAt((36 - sum % 36) % 36);
    }

    // ------------------------------------------------------------------ registration numbers

    @Test
    void gstinNeedsFormatStateCodeAndCheckCharacter() {
        String ok = gstin("27", "AAPFU0939F1");
        assertThat(FraudChecks.validGstin(ok)).isTrue();
        assertThat(FraudChecks.validGstin(" " + ok.toLowerCase(Locale.ROOT) + " ")).isTrue();                 // trimmed + upper-cased
        assertThat(FraudChecks.validGstin(ok + "X")).isFalse();                                               // 16 characters
        assertThat(FraudChecks.validGstin("X" + ok)).isFalse();
        char last = ok.charAt(14);
        assertThat(FraudChecks.validGstin(ok.substring(0, 14) + (last == 'A' ? 'B' : 'A'))).isFalse();       // wrong check character
        assertThat(FraudChecks.validGstin(gstin("00", "AAPFU0939F1"))).isFalse();                             // state 00
        assertThat(FraudChecks.validGstin(gstin("01", "AAPFU0939F1"))).isTrue();
        assertThat(FraudChecks.validGstin(gstin("38", "AAPFU0939F1"))).isTrue();
        assertThat(FraudChecks.validGstin(gstin("39", "AAPFU0939F1"))).isFalse();
        assertThat(FraudChecks.validGstin(gstin("97", "AAPFU0939F1"))).isTrue();                              // other territory
        assertThat(FraudChecks.validGstin(gstin("99", "AAPFU0939F1"))).isTrue();                              // centre jurisdiction
        assertThat(FraudChecks.validGstin(gstin("98", "AAPFU0939F1"))).isFalse();
        assertThat(FraudChecks.validGstin(null)).isFalse();
    }

    @ParameterizedTest(name = "{0} {1} → ok={2}")
    @CsvSource({
            "CIN,U72900TG2020PTC123456,true", "CIN,U72900TG2020PTC12345,false", "CIN,X72900TG2020PTC123456,false",
            "LLPIN,AAB-1234,true", "LLPIN,AAB1234,false", "LLPIN,AAB-12345,false",
            "UDYAM,UDYAM-TS-02-0012345,true", "UDYAM,UDYAM-TS-2-0012345,false", "UDYAM,UDYAM-TS-02-001234,false",
            "TRUST,AB12,true", "TRUST,AB1,false", "GOVT,G.O.Ms.No.12,true",
    })
    void registrationFormats(String type, String number, boolean ok) {
        assertThat(FraudChecks.registrationProblem(type, number).isEmpty()).isEqualTo(ok);
    }

    @Test
    void registrationEdges() {
        assertThat(FraudChecks.registrationProblem("GSTIN", gstin("27", "AAPFU0939F1"))).isEmpty();
        assertThat(FraudChecks.registrationProblem("GSTIN", "27AAPFU0939F1ZZ")).get().asString().contains("GSTIN isn't valid");
        assertThat(FraudChecks.registrationProblem("GSTIN", "")).get().asString().contains("Enter the GSTIN");
        assertThat(FraudChecks.registrationProblem("SHOP", "")).isEmpty();                                   // optional for shops
        assertThat(FraudChecks.registrationProblem("OTHER", " ")).isEmpty();
        assertThat(FraudChecks.registrationProblem("TRUST", "A".repeat(40))).isEmpty();
        assertThat(FraudChecks.registrationProblem("TRUST", "A".repeat(41))).get().asString().contains("too long");
    }

    @Test
    void domainMatchingAndBaseDomains() {
        assertThat(FraudChecks.within("acme.in", "acme.in")).isTrue();
        assertThat(FraudChecks.within("shop.acme.in", "www.acme.in")).isTrue();
        assertThat(FraudChecks.within("evilacme.in", "acme.in")).isFalse();
        assertThat(FraudChecks.within("acme.in.evil.com", "acme.in")).isFalse();
        assertThat(FraudChecks.within("", "acme.in")).isFalse();
        assertThat(FraudChecks.within("acme.in", null)).isFalse();
        assertThat(FraudChecks.baseDomain("shop.acme.co.in")).isEqualTo("acme.co.in");
        assertThat(FraudChecks.baseDomain("mail.dept.gov.in")).isEqualTo("dept.gov.in");
        assertThat(FraudChecks.baseDomain("a.b.acme.com")).isEqualTo("acme.com");
        assertThat(FraudChecks.baseDomain("Acme.IN")).isEqualTo("acme.in");
        assertThat(FraudChecks.baseDomain("x.co.uk.example.org")).isEqualTo("example.org");
        assertThat(FraudChecks.baseDomain(null)).isEmpty();
    }

    @Test
    void regulatedSectorsAndTheNoDomainRoute() {
        for (Industry i : Industry.values()) {
            boolean regulated = i == Industry.BANKING || i == Industry.HEALTHCARE || i == Industry.GOVERNMENT;
            assertThat(FraudChecks.sensitive(i)).as(i.name()).isEqualTo(regulated);
            assertThat(FraudChecks.minDocuments(i)).as(i.name()).isEqualTo(regulated ? 2 : 1);
            assertThat(FraudChecks.noDomainRouteAllowed(i)).as(i.name()).isEqualTo(!regulated && i != Industry.EDUCATION);
        }
        assertThat(FraudChecks.NO_DOMAIN_DOCUMENTS).isEqualTo(2);
    }

    // ------------------------------------------------------------------ what a workflow costs

    static final List<PricingService.Band> BANDS = List.of(new PricingService.Band("WF_SMALL", "Small", 10, 19900, 0),
            new PricingService.Band("WF_MEDIUM", "Medium", 30, 49900, 1), new PricingService.Band("WF_LARGE", "Large", null, 99900, 2));

    static Node n(String id, String type) { return new Node(id, type, null, null, Map.of(), null, null); }

    @Test
    void triggersAreFreeEvenUnknownOnes_unknownStepsStillCount() {
        var s = sizeOf(List.of(n("a", "TRIGGER_GREETING"), n("b", "TRIGGER_SOMETHING_NEW"), n("c", null), n("d", "SEND_TEXT"), n("e", "NOT_A_TYPE")));
        assertThat(s.steps()).isEqualTo(3);           // c (no type), d, e — only the two triggers are free
        assertThat(s.heavySteps()).isZero();
        assertThat(s.units()).isEqualTo(3);
    }

    @Test
    void stepsThatReachOutsideCountThree() {
        for (String heavy : PricingService.HEAVY) assertThat(sizeOf(List.of(n("t", "TRIGGER_API"), n("h", heavy))).units()).as(heavy).isEqualTo(PricingService.HEAVY_UNITS);
        assertThat(PricingService.HEAVY).containsExactlyInAnyOrder("CALL_API", "ORDER_LOOKUP", "ORDER_UPDATE", "SEND_EMAIL", "SEND_SMS", "PAYMENT_LINK", "PAYMENT_STATUS");
        assertThat(PricingService.HEAVY_UNITS).isEqualTo(3);
        assertThat(sizeOf(List.of(n("t", "TRIGGER_API"), n("x", "SEND_NOTIFICATION"))).units()).isEqualTo(1);
    }

    @Test
    void bandBoundaries_andTheLastBandCatchesEverything() {
        assertThat(band(10)).isEqualTo("WF_SMALL");
        assertThat(band(11)).isEqualTo("WF_MEDIUM");
        assertThat(band(30)).isEqualTo("WF_MEDIUM");
        assertThat(band(31)).isEqualTo("WF_LARGE");
        assertThat(band(500)).isEqualTo("WF_LARGE");
        // a band list whose last band still has a maximum: bigger workflows fall into the last band, never "no band"
        var capped = List.of(new PricingService.Band("WF_SMALL", "Small", 10, 1, 0), new PricingService.Band("WF_MEDIUM", "Medium", 30, 2, 1));
        assertThat(sizeOf(texts(40), capped).band().code()).isEqualTo("WF_MEDIUM");
    }

    @Test
    void rupeeFormatting() {
        assertThat(PricingService.rupees(49900)).isEqualTo("₹499");
        assertThat(PricingService.rupees(49950)).isEqualTo("₹499.50");
        assertThat(PricingService.rupees(49905)).isEqualTo("₹499.05");
        assertThat(PricingService.rupees(598800)).isEqualTo("₹5,988");
        assertThat(PricingService.rupees(1_00_00_000_00L)).isEqualTo("₹1,00,00,000");                       // Indian grouping
        assertThat(PricingService.rupees(0)).isEqualTo("₹0");
        assertThat(PricingService.rupees(99_900)).isEqualTo("₹999");
        assertThat(PricingService.rupees(1_00_000_00L)).isEqualTo("₹1,00,000");
        assertThat(PricingService.rupees(12_34_567_89L)).isEqualTo("₹12,34,567.89");
        assertThat(PricingService.rupees(-1_500_00L)).isEqualTo("-₹1,500");
        assertThat(new PricingService.Band("WF_SMALL", "Small", 10, 19900, 0).price()).isEqualTo("₹199/month");
    }

    static List<Node> texts(int n) {
        List<Node> out = new ArrayList<>(List.of(n("t", "TRIGGER_API")));
        for (int i = 0; i < n; i++) out.add(n("s" + i, "SEND_TEXT"));
        return out;
    }
    static String band(int steps) { return sizeOf(texts(steps)).band().code(); }
    static PricingService.Size sizeOf(List<Node> nodes) { return sizeOf(nodes, BANDS); }
    static PricingService.Size sizeOf(List<Node> nodes, List<PricingService.Band> bands) {
        try {
            var m = PricingService.class.getDeclaredMethod("size", WorkflowDefinition.class, List.class);
            m.setAccessible(true);
            return (PricingService.Size) m.invoke(null, new WorkflowDefinition(nodes, List.of()), bands);
        } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
    }

    // ------------------------------------------------------------------ what may be published

    static WorkflowValidator.Result validate(List<Node> nodes, List<Edge> edges) {
        return WorkflowValidator.validate(new WorkflowDefinition(nodes, edges),
                WorkflowValidator.lookups(c -> Optional.empty(), s -> false, b -> b.equals(BIZ), () -> List.of("acme.in")), 5, 30_000);
    }
    static List<String> errors(WorkflowValidator.Result r) { return r.issues().stream().filter(i -> i.severity().equals("ERROR")).map(WorkflowValidator.Issue::message).toList(); }
    static List<Edge> chain(List<Node> nodes) {
        List<Edge> e = new ArrayList<>();
        for (int i = 1; i < nodes.size(); i++) e.add(new Edge("e" + i, nodes.get(i - 1).id(), nodes.get(i).id(), "out"));
        return e;
    }

    @Test
    void nodeAndConnectionLimits() {
        List<Node> at = texts(WorkflowValidator.MAX_NODES - 1);
        assertThat(errors(validate(at, chain(at)))).noneMatch(m -> m.contains("at most"));
        List<Node> over = texts(WorkflowValidator.MAX_NODES);
        assertThat(errors(validate(over, chain(over)))).contains("A workflow can have at most " + WorkflowValidator.MAX_NODES + " nodes.");
        List<Edge> many = new ArrayList<>();
        for (int i = 0; i <= WorkflowValidator.MAX_EDGES; i++) many.add(new Edge("x" + i, "t", "s0", "out"));
        assertThat(errors(validate(texts(1), many))).contains("A workflow can have at most " + WorkflowValidator.MAX_EDGES + " connections.");
        assertThat(WorkflowValidator.MAX_NODES).isEqualTo(500);
        assertThat(WorkflowValidator.MAX_EDGES).isEqualTo(1500);
    }

    @Test
    void aChatCanAskAtMostMaxWaitsQuestions() {
        for (int asks : new int[]{WorkflowValidator.MAX_WAITS, WorkflowValidator.MAX_WAITS + 1}) {
            List<Node> nodes = new ArrayList<>(List.of(new Node("g", "TRIGGER_GREETING", null, null, Map.of("businessAccountId", BIZ.toString()), null, null)));
            for (int i = 0; i < asks; i++) nodes.add(new Node("q" + i, "USER_INPUT", null, null, Map.of("question", "Q" + i, "variable", "v" + i), null, null));
            boolean flagged = errors(validate(nodes, chain(nodes))).contains("A conversation can ask at most " + WorkflowValidator.MAX_WAITS + " questions.");
            assertThat(flagged).as(asks + " questions").isEqualTo(asks > WorkflowValidator.MAX_WAITS);
        }
    }

    @Test
    void idsLabelsAndIncomingTriggerConnections() {
        Node trigger = n("t", "TRIGGER_API");
        assertThat(errors(validate(List.of(trigger, n("bad id!", "SEND_TEXT")), List.of()))).contains("Node id is invalid.");
        assertThat(errors(validate(List.of(trigger, n("a".repeat(64), "SEND_TEXT")), List.of()))).doesNotContain("Node id is invalid.");
        assertThat(errors(validate(List.of(trigger, n("a".repeat(65), "SEND_TEXT")), List.of()))).contains("Node id is invalid.");
        Node l120 = new Node("l", "SEND_TEXT", "x".repeat(120), null, Map.of("text", "hi"), null, null);
        Node l121 = new Node("l", "SEND_TEXT", "x".repeat(121), null, Map.of("text", "hi"), null, null);
        assertThat(errors(validate(List.of(trigger, l120), List.of()))).doesNotContain("Label is too long.");
        assertThat(errors(validate(List.of(trigger, l121), List.of()))).contains("Label is too long.");
        Node s = new Node("s", "SEND_TEXT", null, null, Map.of("text", "hi"), null, null);
        assertThat(errors(validate(List.of(trigger, s), List.of(new Edge("e", "s", "t", "out"))))).contains("A trigger cannot have incoming connections.");
    }

    @Test
    void twoTriggersGiveOneClearMessageInsteadOfAnErrorPerChatStep() {
        Node greet = new Node("g", "TRIGGER_GREETING", "Customer says Hi", null, Map.of("businessAccountId", BIZ.toString()), null, null);
        Node manual = new Node("m", "TRIGGER_MANUAL", "Manual Trigger", null, Map.of(), null, null);
        Node welcome = new Node("w", "SEND_TEXT", "Welcome message", null, Map.of("text", "Hi"), null, null);
        Node menu = new Node("menu", "SERVICE_MENU", "Main menu", null, Map.of("title", "Pick", "options", List.of(Map.of("id", "a", "label", "A"))), null, null);
        List<String> errs = errors(validate(List.of(greet, manual, welcome, menu), List.of(new Edge("e1", "g", "w", "out"), new Edge("e2", "w", "menu", "out"))));
        assertThat(errs).anyMatch(m -> m.startsWith("Only one trigger is allowed per workflow — this one has 2: \"Customer says Hi\", \"Manual Trigger\".")
                && m.contains("keep the customer-message trigger"));
        assertThat(errs).noneMatch(m -> m.contains("is a chat step"));
        // a single non-chat trigger still names each chat step
        assertThat(errors(validate(List.of(manual, welcome, menu), List.of(new Edge("e1", "m", "w", "out"), new Edge("e2", "w", "menu", "out")))))
                .anyMatch(m -> m.contains("\"Main menu\" is a chat step"));
    }
}
