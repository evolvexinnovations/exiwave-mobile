package com.exiwave.connect.ai;

import com.exiwave.connect.ai.Blueprint.Action;
import com.exiwave.connect.ai.Blueprint.Option;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowValidator;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

class WorkflowDraftingTest {
    static final UUID BIZ = UUID.randomUUID();
    static final String HOSPITAL = "I operate a hospital. When a customer sends Hi, display appointment booking, doctor availability, lab reports and emergency assistance. "
            + "If the customer selects appointment booking, collect the department, doctor, date and preferred time. Connect to our hospital management software.";

    static WorkflowValidator.Result validate(WorkflowDefinition d) {
        return WorkflowValidator.validate(d, WorkflowValidator.lookups(c -> Optional.empty(), s -> false, b -> b.equals(BIZ), () -> List.of("citycare.in")), 5, 30_000);
    }

    @Test
    void rulesReadTheMenuTheQuestionsAndTheSystemFromTheDescription() {
        Blueprint bp = RulesBlueprinter.draft(HOSPITAL, "City Care", "Healthcare — Hospitals");
        List<String> labels = bp.options().stream().map(Option::label).toList();
        assertThat(labels).containsExactly("Appointment booking", "Doctor availability", "Lab reports", "Emergency assistance");
        Option appt = bp.options().get(0);
        assertThat(appt.action()).isEqualTo(Action.FORM);
        assertThat(appt.fields()).extracting(Blueprint.Field::variable).containsExactly("department", "doctor", "date", "preferredTime");
        assertThat(bp.options().get(1).action()).isEqualTo(Action.LOOKUP);
        assertThat(bp.options().get(1).system()).isEqualTo("hospital management software");
        assertThat(bp.options().get(2).action()).isEqualTo(Action.LOOKUP);
        assertThat(bp.options().get(3).action()).isEqualTo(Action.HANDOFF);
        assertThat(bp.missing()).noneMatch(m -> m.contains("starter menu"));
    }

    @Test
    void theCompiledDraftIsAValidWorkflowExceptTheSystemsTheOwnerMustConnect() {
        BlueprintCompiler.Compiled c = BlueprintCompiler.compile(RulesBlueprinter.draft(HOSPITAL, "City Care", "Healthcare"), BIZ);
        WorkflowDefinition d = c.definition();
        assertThat(d.trigger().type()).isEqualTo("TRIGGER_GREETING");
        assertThat(d.nodes()).extracting(WorkflowDefinition.Node::type).contains("SERVICE_MENU", "USER_INPUT", "CONFIRMATION", "CREATE_REVIEW_TASK", "HANDOFF")
                .doesNotContain("CALL_API");                                                       // look-ups wait for a system: the team answers meanwhile
        List<WorkflowValidator.Issue> errors = validate(d).issues().stream().filter(i -> i.severity().equals("ERROR")).toList();
        assertThat(errors).isEmpty();                                                              // the draft can be tried and published as it is
        assertThat(c.notes()).anyMatch(n -> n.contains("hospital management software") && n.contains("Systems & APIs"));
        assertThat(c.notes()).anyMatch(n -> n.contains("HIGH priority"));                     // emergency
        assertThat(c.sampleConversation().get(0)).isEqualTo("Customer: Hi");
        assertThat(String.join("\n", c.sampleConversation())).contains("1. Appointment booking").contains("Which department would you like?");
    }

    @Test
    void withoutOptionsInTheTextAStarterMenuForTheIndustryIsUsedAndSaidSo() {
        Blueprint bp = RulesBlueprinter.draft("We sell clothes and want to talk to our customers.", "Fashion Hub", "Retail");
        assertThat(bp.options()).extracting(Option::label).contains("Shop products", "Track my order");
        assertThat(bp.missing()).anyMatch(m -> m.contains("starter menu"));
        assertThat(validate(BlueprintCompiler.compile(bp, BIZ).definition()).issues().stream().filter(i -> i.severity().equals("ERROR")))
                .allMatch(i -> i.nodeId().endsWith("_api"));
    }

    @Test
    void exiJsonIsParsedLenientlyAndSecretsAreNeverAsked() {
        WorkflowGenerator g = new WorkflowGenerator(null, null, null, null, null, null, null, null, new ObjectMapper(), null, null);
        String reply = "Here you go:\n```json\n{\"name\":\"Bank help\",\"welcome\":\"Namaste {{customer.name}}!\",\"menuTitle\":\"Choose a service\",\"options\":["
                + "{\"label\":\"Cards\",\"action\":\"SUBMENU\",\"text\":\"Card services\",\"submenu\":[{\"label\":\"Block my card\",\"action\":\"HANDOFF\"},{\"label\":\"Card offers\",\"action\":\"PRODUCTS\",\"category\":\"Cards\"}]},"
                + "{\"label\":\"Balance\",\"action\":\"lookup\",\"system\":\"core banking\",\"fields\":[{\"variable\":\"accountLast4\",\"question\":\"Last 4 digits of your account?\",\"type\":\"NUMBER\"}]},"
                + "{\"label\":\"Update KYC\",\"action\":\"FORM\",\"fields\":[{\"variable\":\"name\",\"question\":\"Your name?\"},{\"variable\":\"otp\",\"question\":\"Send the OTP you received\"}]},"
                + "{\"label\":\"Weird\",\"action\":\"TELEPORT\"}],\"missing\":[\"Connect core banking\"]}\n```";
        Blueprint bp = g.parse(reply);
        assertThat(bp).isNotNull();
        assertThat(bp.options()).hasSize(4);
        assertThat(bp.options().get(0).submenu()).hasSize(2);
        assertThat(bp.options().get(1).action()).isEqualTo(Action.LOOKUP);
        assertThat(bp.options().get(3).action()).isEqualTo(Action.INFO);                      // unknown action → information
        BlueprintCompiler.Compiled c = BlueprintCompiler.compile(bp, BIZ);
        assertThat(c.definition().nodes()).noneMatch(n -> "otp".equals(n.cfg().get("variable")));
        assertThat(c.notes()).anyMatch(n -> n.contains("never collect those in chat")).contains("Connect core banking");
        assertThat(c.definition().nodes()).filteredOn(n -> n.type().equals("SERVICE_MENU")).hasSize(2);
        assertThat(validate(c.definition()).issues().stream().filter(i -> i.severity().equals("ERROR"))).allMatch(i -> i.nodeId().endsWith("_api"));
        assertThat(g.parse("no json here")).isNull();
        assertThat(g.parse("{\"options\": []}")).isNull();
    }
}
