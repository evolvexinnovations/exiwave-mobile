package com.exiwave.connect.ai;

import com.exiwave.connect.ai.Blueprint.Action;
import com.exiwave.connect.ai.Blueprint.Field;
import com.exiwave.connect.ai.Blueprint.Option;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** "Look it up in my system" from the guided setup: a connected system, an address with {answer}, and a reply with {fields}. */
class LookupBlueprintTest {
    static final UUID BIZ = UUID.randomUUID();
    static final String CONN = UUID.randomUUID().toString();

    static Node node(BlueprintCompiler.Compiled c, String type) {
        return c.definition().nodes().stream().filter(n -> n.type().equals(type)).findFirst().orElseThrow();
    }

    @Test void readyLookupUsesTheSystemTheAddressAndTheReply() {
        Option balance = new Option("Check balance", null, Action.LOOKUP, null, List.of(new Field("accountNumber", "Please send your account number.", "TEXT")),
                null, null, List.of(), CONN, "/accounts/{answer}", "Hi {owner.name}, your balance is ₹{balance}. {{customer.name}} thanks!");
        var c = BlueprintCompiler.compile(new Blueprint("Bank", "Welcome", "Menu", List.of(balance), List.of()), BIZ);
        Node api = node(c, "CALL_API");
        assertThat(api.config()).containsEntry("connectorId", CONN).containsEntry("method", "GET");
        assertThat(api.config().get("path")).isEqualTo("/accounts/{{vars.accountNumber}}");
        String text = String.valueOf(c.definition().nodes().stream().filter(n -> n.id().equals(api.id().replace("_api", "_res"))).findFirst().orElseThrow().config().get("text"));
        assertThat(text).isEqualTo("Hi {{nodes." + api.id() + ".output.body.owner.name}}, your balance is ₹{{nodes." + api.id() + ".output.body.balance}}. {{customer.name}} thanks!");
        assertThat(c.notes()).noneMatch(n -> n.contains("Check balance"));
        assertThat(c.definition().edges()).anyMatch(e -> e.source().equals(api.id()) && "error".equals(e.sourceHandle()));
        // Simulate chat shows where each value lands
        var sample = com.exiwave.connect.conversation.ConversationSimulator.sampleBody(c.definition(), api.id());
        assertThat(sample).containsEntry("balance", "‹balance›");
        assertThat(sample.get("owner")).isEqualTo(java.util.Map.of("name", "‹name›"));
    }

    @Test void withoutASystemItStillWorksAndSaysWhatIsMissing() {
        Option o = new Option("Booking status", null, Action.LOOKUP, null, List.of(new Field("booking", "Your booking number?", "TEXT")), null, "clinic software", List.of());
        var c = BlueprintCompiler.compile(new Blueprint("Clinic", "Welcome", "Menu", List.of(o), List.of()), BIZ);
        assertThat(c.definition().nodes()).noneMatch(n -> n.type().equals("CALL_API"));   // the team answers until a system is chosen
        assertThat(c.notes()).anyMatch(n -> n.contains("Booking status") && n.contains("clinic software"));
        assertThat(com.exiwave.connect.workflow.WorkflowValidator.class).isNotNull();
    }

    @Test void unsafeAddressesAreNotUsed() {
        for (String bad : List.of("https://evil.example/{answer}", "/../admin/{answer}", "/accounts/123")) {
            Option o = new Option("X", null, Action.LOOKUP, null, List.of(), null, null, List.of(), CONN, bad, "{a}");
            var c = BlueprintCompiler.compile(new Blueprint("B", "W", "M", List.of(o), List.of()), BIZ);
            assertThat(c.definition().nodes()).as(bad).noneMatch(n -> n.type().equals("CALL_API"));
        }
    }

    @Test void privateValuesAreNeverPutInTheReply() {
        String r = BlueprintCompiler.replyTemplate("Card {bank.cardNumber}, pin {user.pin}, pw {password}, born {birthDate}, balance {balance}, spinner {spinner}", "n");
        assertThat(r).doesNotContain("cardNumber").doesNotContain("user.pin").doesNotContain("password").doesNotContain("birthDate")
                .contains("{{nodes.n.output.body.balance}}").contains("{{nodes.n.output.body.spinner}}").contains("••••");
    }

    @Test void plainWishesBecomeButtons() {
        Blueprint bp = RulesBlueprinter.draft("My customers should be able to check their balance, block a card and ask about home loans.", "TEST Bank", "Banking");
        assertThat(bp.options()).extracting(Option::label).contains("Check balance", "Block card", "Home loans");
        assertThat(bp.options().stream().filter(o -> o.label().equals("Home loans")).findFirst().orElseThrow().action()).isEqualTo(Action.FORM);
        assertThat(bp.options().stream().filter(o -> o.label().equals("Check balance")).findFirst().orElseThrow().action()).isEqualTo(Action.LOOKUP);
        assertThat(bp.options().stream().filter(o -> o.label().equals("Block card")).findFirst().orElseThrow().action()).isEqualTo(Action.HANDOFF);
        Blueprint clinic = RulesBlueprinter.draft("Patients want to book an appointment, see their lab reports or talk to a nurse", "City Clinic", "Healthcare");
        assertThat(clinic.options()).extracting(Option::label).contains("Book appointment", "See lab reports");
    }

    @Test void seeingThingsIsTheCatalogueButTimingsArePlainInfo() {
        assertThat(RulesBlueprinter.classify("see sarees")).isEqualTo(Blueprint.Action.PRODUCTS);
        assertThat(RulesBlueprinter.classify("browse our cakes")).isEqualTo(Blueprint.Action.PRODUCTS);
        assertThat(RulesBlueprinter.classify("see our timings")).isEqualTo(Blueprint.Action.INFO);
        assertThat(RulesBlueprinter.classify("see their lab reports")).isEqualTo(Blueprint.Action.LOOKUP);
    }

    @Test void camelCaseVariablesKeepTheirWordsForTheConfirmation() {
        assertThat(BlueprintCompiler.camel("orderNumber")).isEqualTo("orderNumber");
        assertThat(BlueprintCompiler.camel("Please share your order number")).isEqualTo("orderNumber");
        assertThat(BlueprintCompiler.camel("ordernumber")).isEqualTo("ordernumber");
        assertThat(BlueprintCompiler.camel("AWB / tracking no.")).isEqualTo("awbTrackingNo");
    }

    @Test void replyTemplateLeavesExistingTemplatesAlone() {
        assertThat(BlueprintCompiler.replyTemplate("{{vars.x}} and {items.0.name}", "n")).isEqualTo("{{vars.x}} and {{nodes.n.output.body.items.0.name}}");
    }
}
