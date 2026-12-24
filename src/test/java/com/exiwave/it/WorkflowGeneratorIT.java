package com.exiwave.it;

import com.exiwave.assistant.AssistantAnswerer;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.when;

/**
 * "Describe it, Exi drafts it": the generator returns an editable draft (nothing saved), the draft becomes an ordinary
 * workflow, and simulating "Hi" shows the generated menu. Exi's AI path is exercised with a stubbed provider reply; when the
 * provider answers nonsense, the rules draft is used and the owner is told.
 */
class WorkflowGeneratorIT extends AbstractIT {
    @MockitoBean AssistantAnswerer exi;

    static final String HOSPITAL = "I operate a hospital. When a customer sends Hi, display appointment booking, doctor availability, lab reports and emergency assistance. "
            + "If the customer selects appointment booking, collect the department, doctor, date and preferred time. Connect to our hospital management software.";

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int status(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    String setUp(Session owner) throws Exception {
        String orgId = ok(postJson("/api/v1/connect/register", owner, Map.of("name", "City Care Hospital", "industryCode", "HEALTHCARE",
                "subIndustryCode", "HOSPITALS", "acceptTerms", true))).get("id").asText();
        ok(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", owner,
                Map.of("handle", "gen" + UUID.randomUUID().toString().substring(0, 6), "displayName", "City Care Hospital " + UUID.randomUUID().toString().substring(0, 6))));
        return orgId;
    }

    @Test
    void rulesDraft_becomesAWorkflow_andHiShowsTheGeneratedMenu() throws Exception {
        when(exi.enabled()).thenReturn(false);
        Session owner = signUp(), stranger = signUp();
        String orgId = setUp(owner), o = "/api/v1/connect/orgs/" + orgId;

        assertThat(ok(getAs("/api/v1/connect/workflow-generator", owner)).get("ai").asBoolean()).isFalse();
        assertThat(status(postJson(o + "/workflows/generate", stranger, Map.of("description", HOSPITAL)))).isEqualTo(404);
        assertThat(status(postJson(o + "/workflows/generate", owner, Map.of("description", "hi")))).isEqualTo(400);

        JsonNode draft = ok(postJson(o + "/workflows/generate", owner, Map.of("description", HOSPITAL)));
        assertThat(draft.get("source").asText()).isEqualTo("RULES");
        assertThat(draft.get("industry").asText()).contains("Healthcare").contains("Hospitals");
        assertThat(draft.get("businessAccountId").isNull()).isFalse();
        assertThat(draft.get("menu").toString()).contains("Appointment booking").contains("Emergency assistance\",\"action\":\"HANDOFF");
        assertThat(draft.get("toSetUp").toString()).contains("hospital management software");
        assertThat(draft.get("sampleConversation").get(0).asText()).isEqualTo("Customer: Hi");
        assertThat(ok(getAs(o + "/workflows", owner)).toString()).doesNotContain(draft.get("name").asText());   // nothing saved

        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", draft.get("name").asText(), "definition", draft.get("definition"))))
                .get("workflow").get("id").asText();
        String sim = ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"))))).toString();
        assertThat(sim).contains("Welcome to City Care Hospital").contains("Appointment booking").contains("Lab reports");
        String form = ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", "1"))))).toString();
        assertThat(form).contains("Which department would you like?");
    }

    /** 24 Dec: Simulate chat remembers values set with the builder's key/value list, exactly like the live chat. */
    @Test
    void simulateChat_transformListFormIsRemembered() throws Exception {
        Session owner = signUp();
        String orgId = setUp(owner), o = "/api/v1/connect/orgs/" + orgId;
        String ba = ok(getAs(o + "/business-accounts", owner)).get(0).get("id").asText();
        Map<String, Object> def = Map.of(
                "nodes", List.of(
                        Map.of("id", "greet", "type", "TRIGGER_GREETING", "label", "Hi", "config", Map.of("businessAccountId", ba, "entry", true)),
                        Map.of("id", "set", "type", "TRANSFORM", "label", "Remember", "config", Map.of("set", List.of(Map.of("key", "product", "value", "ExiTracker")))),
                        Map.of("id", "bye", "type", "END_CONVERSATION", "label", "Bye", "config", Map.of("text", "Your interest in {{vars.product}} is noted."))),
                "edges", List.of(Map.of("id", "e1", "source", "greet", "target", "set", "sourceHandle", "out"),
                        Map.of("id", "e2", "source", "set", "target", "bye", "sourceHandle", "out")));
        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", "Remember test", "definition", def))).get("workflow").get("id").asText();
        String sim = ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"))))).toString();
        assertThat(sim).contains("Your interest in ExiTracker is noted.");
    }

    /** 23 Dec: "Review my chat" on a generated draft — members only, nothing changed, findings name real steps. */
    @Test
    void reviewMyChat_followsEveryPath_andNamesTheStepToFix() throws Exception {
        when(exi.enabled()).thenReturn(false);
        Session owner = signUp(), stranger = signUp();
        String orgId = setUp(owner), o = "/api/v1/connect/orgs/" + orgId;
        JsonNode draft = ok(postJson(o + "/workflows/generate", owner, Map.of("description", HOSPITAL)));
        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", draft.get("name").asText(), "definition", draft.get("definition"))))
                .get("workflow").get("id").asText();
        assertThat(status(postJson(o + "/workflows/" + wf + "/review", stranger, Map.of()))).isEqualTo(404);
        JsonNode r = ok(postJson(o + "/workflows/" + wf + "/review", owner, Map.of()));
        assertThat(r.get("paths").asInt()).isGreaterThan(3);
        assertThat(r.get("summary").asText()).contains("ways a customer can go through this chat");
        java.util.Set<String> ids = new java.util.HashSet<>();
        draft.get("definition").get("nodes").forEach(n -> ids.add(n.get("id").asText()));
        r.get("findings").forEach(f -> assertThat(ids).contains(f.get("nodeId").asText()));
    }

    @Test
    void exiDraftsFromTheDescription_andNonsenseFallsBackToRules() throws Exception {
        when(exi.enabled()).thenReturn(true);
        when(exi.draft(anyList(), anyInt())).thenReturn(Optional.of("""
                ```json
                {"name":"City Care help desk","welcome":"Namaste! Welcome to {{business.name}}.","menuTitle":"Pick a service",
                 "options":[{"label":"Book appointment","action":"FORM","text":"Thanks, our desk will confirm.",
                             "fields":[{"variable":"department","question":"Which department?","type":"TEXT"},{"variable":"date","question":"Which date?","type":"DATE"}]},
                            {"label":"Visiting hours","action":"INFO","text":"Visiting hours are 4–7 pm."},
                            {"label":"Emergency","action":"HANDOFF","text":"Connecting you to our emergency desk."}],
                 "missing":["Add the real visiting hours"]}
                ```"""));
        Session owner = signUp();
        String orgId = setUp(owner), o = "/api/v1/connect/orgs/" + orgId;
        assertThat(ok(getAs("/api/v1/connect/workflow-generator", owner)).get("ai").asBoolean()).isTrue();

        JsonNode draft = ok(postJson(o + "/workflows/generate", owner, Map.of("description", HOSPITAL)));
        assertThat(draft.get("source").asText()).isEqualTo("EXI_AI");
        assertThat(draft.get("name").asText()).isEqualTo("City Care help desk");
        assertThat(draft.get("toSetUp").toString()).contains("Add the real visiting hours");
        assertThat(draft.get("validation").get("valid").asBoolean()).as(draft.get("validation").toString()).isTrue();
        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", "Exi draft", "definition", draft.get("definition")))).get("workflow").get("id").asText();
        String sim = ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", "2"))))).toString();
        assertThat(sim).contains("Namaste! Welcome to City Care Hospital ").contains("Visiting hours are 4–7 pm.");

        when(exi.draft(anyList(), anyInt())).thenReturn(Optional.of("Sorry, I can't help with that."));
        JsonNode fallback = ok(postJson(o + "/workflows/generate", owner, Map.of("description", HOSPITAL)));
        assertThat(fallback.get("source").asText()).isEqualTo("RULES");
        assertThat(fallback.get("toSetUp").get(0).asText()).contains("didn't answer");
    }

    @Test
    void guidedSetup_buildsAValidShopFlow_withoutAnySystemToConnect() throws Exception {
        Session owner = signUp(), stranger = signUp();
        String orgId = setUp(owner), o = "/api/v1/connect/orgs/" + orgId;
        Map<String, Object> body = Map.of("name", "Shop chat", "welcome", "Namaste! Welcome to {{business.name}}.", "menuTitle", "What would you like?",
                "options", List.of(
                        Map.of("label", "Shop our sarees", "action", "PRODUCTS"),
                        Map.of("label", "Track my order", "action", "FORM", "fields", List.of(Map.of("variable", "orderNumber", "question", "Please send your order number.")),
                                "text", "Thanks! Our team will check your order and reply here."),
                        Map.of("label", "Store timings", "action", "INFO", "text", "We are open 10 am – 9 pm, all days."),
                        Map.of("label", "Talk to our team", "action", "HANDOFF")));
        assertThat(status(postJson(o + "/workflows/compose", stranger, body))).isEqualTo(404);
        assertThat(status(postJson(o + "/workflows/compose", owner, Map.of("options", List.of())))).isEqualTo(400);

        JsonNode draft = ok(postJson(o + "/workflows/compose", owner, body));
        assertThat(draft.get("source").asText()).isEqualTo("GUIDED");
        assertThat(draft.get("validation").get("issues").toString()).doesNotContain("\"ERROR\"");
        assertThat(draft.get("sampleConversation").get(0).asText()).isEqualTo("Customer: Hi");
        assertThat(ok(getAs(o + "/workflows", owner)).toString()).doesNotContain("Shop chat");   // nothing saved

        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", "Shop chat", "definition", draft.get("definition")))).get("workflow").get("id").asText();
        String hi = ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"))))).toString();
        assertThat(hi).contains("Namaste! Welcome to City Care Hospital").contains("Shop our sarees").contains("Track my order").contains("Talk to our team");
        String track = ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", "2"))))).toString();
        assertThat(track).contains("Please send your order number.");
        String info = ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", "3"))))).toString();
        assertThat(info).contains("We are open 10 am");
    }
}
