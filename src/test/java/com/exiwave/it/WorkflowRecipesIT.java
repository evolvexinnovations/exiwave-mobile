package com.exiwave.it;

import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.notifications.NotificationRepositories;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The guided "other kinds of workflow": reply when a customer sends a word, and remind the team at a fixed time. The
 * reminder is published, runs on its calendar schedule, lands in the person's inbox and rings their phone.
 */
class WorkflowRecipesIT extends AbstractIT {
    @Autowired ConnectRepositories.Workflows workflowRepo;
    @Autowired ConnectRepositories.Notifications notificationRepo;
    @Autowired NotificationRepositories.Outbox outbox;

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int status(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    String setUp(Session owner, boolean withBusiness) throws Exception {
        String sfx = UUID.randomUUID().toString().substring(0, 6);
        String orgId = ok(postJson("/api/v1/connect/register", owner, Map.of("name", "Lakshmi Sarees " + sfx, "industryCode", "RETAIL", "acceptTerms", true))).get("id").asText();
        if (withBusiness) ok(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", owner, Map.of("handle", "rcp" + sfx, "displayName", "Lakshmi Sarees " + sfx)));
        return orgId;
    }

    @Test
    void keywordReply_answersTheWord() throws Exception {
        Session owner = signUp();
        String o = "/api/v1/connect/orgs/" + setUp(owner, true);
        JsonNode draft = ok(postJson(o + "/workflows/recipe", owner, Map.of("kind", "KEYWORD_REPLY", "keywords", List.of("timings", " Timings ", "open"),
                "action", Map.of("label", "Shop timings", "action", "INFO", "text", "We are open 10 am to 9 pm, all days."))));
        assertThat(draft.get("name").asText()).isEqualTo("Reply to \"timings\"");
        assertThat(draft.get("validation").get("valid").asBoolean()).as(draft.get("validation").toString()).isTrue();
        JsonNode trig = draft.get("definition").get("nodes").get(0);
        assertThat(trig.get("type").asText()).isEqualTo("TRIGGER_KEYWORD");
        assertThat(trig.get("config").get("keywords").toString()).isEqualTo("[\"timings\",\"open\"]");   // duplicates dropped
        assertThat(ok(getAs(o + "/workflows", owner)).toString()).doesNotContain("Reply to");   // nothing saved

        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", draft.get("name").asText(), "definition", draft.get("definition")))).get("workflow").get("id").asText();
        String sim = ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "what are your timings?"))))).toString();
        assertThat(sim).contains("We are open 10 am to 9 pm");

        // a few questions instead of an answer
        JsonNode form = ok(postJson(o + "/workflows/recipe", owner, Map.of("kind", "KEYWORD_REPLY", "keywords", List.of("bulk"),
                "action", Map.of("label", "Bulk order", "action", "FORM", "fields", List.of(Map.of("question", "How many pieces?", "type", "NUMBER"))))));
        assertThat(form.get("validation").get("valid").asBoolean()).isTrue();
        assertThat(form.get("definition").toString()).contains("CREATE_REVIEW_TASK").contains("How many pieces?");
    }

    @Test
    void teamReminder_runsAtItsTime_andRingsThePhone() throws Exception {
        Session owner = signUp(), stranger = signUp();
        String o = "/api/v1/connect/orgs/" + setUp(owner, false);
        ok(putJson("/api/v1/devices/me/push-token", owner, Map.of("pushToken", "ExponentPushToken[recipe-" + UUID.randomUUID() + "]", "provider", "EXPO")));

        // only team members; times must be real times
        assertThat(status(postJson(o + "/workflows/recipe", owner, Map.of("kind", "TEAM_REMINDER", "time", "09:00", "recipients", List.of(stranger.userId()),
                "title", "Stock check")))).isEqualTo(400);
        assertThat(status(postJson(o + "/workflows/recipe", owner, Map.of("kind", "TEAM_REMINDER", "time", "9 baje", "recipients", List.of(owner.userId()),
                "title", "Stock check")))).isEqualTo(400);
        assertThat(status(postJson(o + "/workflows/recipe", stranger, Map.of("kind", "TEAM_REMINDER", "time", "09:00")))).isEqualTo(404);

        JsonNode draft = ok(postJson(o + "/workflows/recipe", owner, Map.of("kind", "TEAM_REMINDER", "time", "09:00", "days", List.of("MON", "TUE", "WED", "THU", "FRI", "SAT"),
                "recipients", List.of(owner.userId()), "title", "Stock check", "message", "Count the silk sarees and note what is running low.", "createTask", true)));
        assertThat(draft.get("name").asText()).isEqualTo("Stock check");
        assertThat(draft.get("validation").get("valid").asBoolean()).as(draft.get("validation").toString()).isTrue();
        assertThat(draft.get("definition").toString()).contains("TRIGGER_SCHEDULE").contains("SEND_NOTIFICATION").contains("CREATE_REVIEW_TASK");

        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", "Stock check", "definition", draft.get("definition")))).get("workflow").get("id").asText();
        JsonNode pub = ok(postJson(o + "/workflows/" + wf + "/publish", owner, Map.of()));
        // the builder keeps editing right after publishing: the version it was given must be the current one
        assertThat(pub.get("version").asLong()).isEqualTo(ok(getAs(o + "/workflows/" + wf, owner)).get("version").asLong());
        ok(putJson(o + "/workflows/" + wf + "/draft", owner, Map.of("name", "Stock check", "definition", pub.get("draft"), "expectedVersion", pub.get("version").asLong())));
        pub = ok(postJson(o + "/workflows/" + wf + "/publish", owner, Map.of()));
        var saved = workflowRepo.findById(UUID.fromString(wf)).orElseThrow();
        assertThat(saved.getScheduleRule()).isEqualTo("09:00 MON,TUE,WED,THU,FRI,SAT Asia/Kolkata");
        assertThat(saved.getNextRunAt()).isAfter(Instant.now());

        // make it due now; the engine runs it and moves it to the next working day at 9
        saved.setNextRunAt(Instant.now().minusSeconds(5));
        workflowRepo.saveAndFlush(saved);
        long deadline = System.currentTimeMillis() + 20_000;
        boolean sent = false;
        while (System.currentTimeMillis() < deadline && !sent) {
            sent = notificationRepo.findByRecipientUserIdOrderByCreatedAtDesc(owner.userId(), org.springframework.data.domain.PageRequest.of(0, 5))
                    .stream().anyMatch(n -> "Stock check".equals(n.getSubject()));
            if (!sent) Thread.sleep(200);
        }
        assertThat(sent).as("reminder delivered to the inbox").isTrue();
        long pushDeadline = System.currentTimeMillis() + 5_000;
        boolean pushed = false;
        while (System.currentTimeMillis() < pushDeadline && !pushed) {
            pushed = outbox.findAll().stream().anyMatch(p -> p.getUserId().equals(owner.userId()) && "connect.notify".equals(p.getType()));
            if (!pushed) Thread.sleep(100);
        }
        assertThat(pushed).as("reminder pushed to the phone").isTrue();
        var after = workflowRepo.findById(UUID.fromString(wf)).orElseThrow();
        var local = after.getNextRunAt().atZone(java.time.ZoneId.of("Asia/Kolkata"));
        assertThat(local.toLocalTime()).isEqualTo(java.time.LocalTime.of(9, 0));
        assertThat(local.getDayOfWeek()).isNotEqualTo(java.time.DayOfWeek.SUNDAY);
    }

    @Test
    void scheduleWithoutTimeOrMinutes_isExplained() throws Exception {
        Session owner = signUp();
        String o = "/api/v1/connect/orgs/" + setUp(owner, false);
        JsonNode v = ok(postJson(o + "/workflows", owner, Map.of("name", "No time", "definition", Map.of("nodes", List.of(
                Map.of("id", "t", "type", "TRIGGER_SCHEDULE", "label", "When", "position", Map.of("x", 0, "y", 0), "config", Map.of()),
                Map.of("id", "n", "type", "CREATE_REVIEW_TASK", "label", "Task", "position", Map.of("x", 0, "y", 100), "config", Map.of("title", "x"))),
                "edges", List.of(Map.of("id", "e", "source", "t", "target", "n", "sourceHandle", "out"))))));
        assertThat(v.get("validation").get("valid").asBoolean()).isFalse();
        assertThat(v.get("validation").toString()).contains("choose a time");
    }

    @Test
    void validateRuleThatChecksNothing_isExplained_andCatalogNoteOnlyWhenEmpty() throws Exception {
        Session owner = signUp();
        String o = "/api/v1/connect/orgs/" + setUp(owner, true);
        JsonNode v = ok(postJson(o + "/workflows", owner, Map.of("name", "Rules", "definition", Map.of("nodes", List.of(
                Map.of("id", "t", "type", "TRIGGER_API", "label", "API", "position", Map.of("x", 0, "y", 0), "config", Map.of()),
                Map.of("id", "v", "type", "VALIDATE", "label", "Check", "position", Map.of("x", 0, "y", 100), "config", Map.of("rules", List.of(Map.of("field", "input.orderId")))),
                Map.of("id", "k", "type", "CREATE_REVIEW_TASK", "label", "Task", "position", Map.of("x", 0, "y", 200), "config", Map.of("title", "x"))),
                "edges", List.of(Map.of("id", "e1", "source", "t", "target", "v", "sourceHandle", "out"), Map.of("id", "e2", "source", "v", "target", "k", "sourceHandle", "valid"))))));
        assertThat(v.get("validation").toString()).contains("doesn't check anything");

        Map<String, Object> req = Map.of("kind", "KEYWORD_REPLY", "keywords", List.of("show"), "action", Map.of("label", "Our products", "action", "PRODUCTS"));
        assertThat(ok(postJson(o + "/workflows/recipe", owner, req)).get("toSetUp").toString()).contains("Add published items");
        ok(postJson(o + "/catalog/items", owner, Map.of("type", "PRODUCT", "name", "Saree", "priceMinor", 99900, "currency", "INR", "status", "PUBLISHED")));
        assertThat(ok(postJson(o + "/workflows/recipe", owner, req)).get("toSetUp").toString()).doesNotContain("Add published items");
    }
}
