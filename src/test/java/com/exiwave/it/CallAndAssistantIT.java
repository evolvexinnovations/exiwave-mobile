package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class CallAndAssistantIT extends AbstractIT {

    @Test
    void callLifecycleAndSignallingAuthorization() throws Exception {
        Session a = signUp();
        Session b = signUp();
        Session eve = signUp();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
        JsonNode call = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "VIDEO")).andExpect(status(200)).andReturn());
        String id = call.get("id").asText();
        assertThat(call.get("state").asText()).isEqualTo("RINGING");
        // A second call while one is live is refused; an outsider cannot signal or accept
        body(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andExpect(status(409)).andReturn());
        postJson("/api/v1/calls/" + id + "/signal", eve, Map.of("kind", "offer", "payload", "sdp")).andExpect(status(403));
        postJson("/api/v1/calls/" + id + "/accept", eve).andExpect(status(403));
        postJson("/api/v1/calls/" + id + "/accept", a).andExpect(status(403));
        postJson("/api/v1/calls/" + id + "/signal", a, Map.of("kind", "offer", "payload", "sdp-offer")).andExpect(status(200));
        JsonNode accepted = data(postJson("/api/v1/calls/" + id + "/accept", b).andExpect(status(200)).andReturn());
        assertThat(accepted.get("state").asText()).isEqualTo("ACCEPTED");
        postJson("/api/v1/calls/" + id + "/signal", b, Map.of("kind", "answer", "payload", "sdp-answer")).andExpect(status(200));
        postJson("/api/v1/calls/" + id + "/signal", b, Map.of("kind", "screen-share", "payload", "on")).andExpect(status(200));
        // TC-128: "on hold" (a SIM call took over) is relayed like any other signal; unknown kinds are still refused.
        postJson("/api/v1/calls/" + id + "/signal", b, Map.of("kind", "hold", "payload", "{\"on\":true}")).andExpect(status(200));
        postJson("/api/v1/calls/" + id + "/signal", b, Map.of("kind", "hold", "payload", "{\"on\":false}")).andExpect(status(200));
        postJson("/api/v1/calls/" + id + "/signal", b, Map.of("kind", "not-a-kind", "payload", "x")).andExpect(status(400));
        JsonNode connected = data(postJson("/api/v1/calls/" + id + "/connected", a).andExpect(status(200)).andReturn());
        assertThat(connected.get("state").asText()).isEqualTo("CONNECTED");
        assertThat(connected.get("screenShare").asBoolean()).isTrue();
        JsonNode ended = data(postJson("/api/v1/calls/" + id + "/end", b).andExpect(status(200)).andReturn());
        assertThat(ended.get("endReason").asText()).isEqualTo("COMPLETED");
        postJson("/api/v1/calls/" + id + "/signal", a, Map.of("kind", "ice-candidate", "payload", "x")).andExpect(status(409));
        assertThat(data(getAs("/api/v1/calls/history", a).andReturn()).get("items")).hasSize(1);
        getAs("/api/v1/calls/" + id, eve).andExpect(status(404));
        // Callee declines next time
        JsonNode second = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andReturn());
        assertThat(data(postJson("/api/v1/calls/" + second.get("id").asText() + "/decline", b).andReturn()).get("endReason").asText()).isEqualTo("DECLINED");
        // Callee goes DND: calls are refused at initiation
        patchJson("/api/v1/privacy/policy", b, Map.of("dndEnabled", true)).andExpect(status(200));
        postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andExpect(status(403));
        JsonNode ice = data(getAs("/api/v1/calls/ice-servers", a).andReturn());
        assertThat(ice.get("iceServers").size()).isGreaterThanOrEqualTo(1);
    }

    @Test
    void assistantUsesNormalAuthorizationAndConfirmation() throws Exception {
        Session a = signUp();
        Session mom = signUp();
        patchJson("/api/v1/users/me", mom, Map.of("displayName", "Mom")).andExpect(status(200));
        // Not a contact yet: @exi cannot find her
        JsonNode r0 = data(postJson("/api/v1/assistant/ask", a, Map.of("text", "@exi call Mom", "timezone", "Asia/Kolkata")).andReturn());
        assertThat(r0.get("status").asText()).isEqualTo("NEEDS_CLARIFICATION");
        postJson("/api/v1/contacts", a, Map.of("userId", mom.userId(), "alias", "Mom")).andExpect(status(200));
        // Mom's call policy is CONTACTS_ONLY and she hasn't added A: policy blocks the call, assistant reports it honestly
        JsonNode r1 = data(postJson("/api/v1/assistant/ask", a, Map.of("text", "call Mom")).andReturn());
        assertThat(r1.get("status").asText()).isEqualTo("FAILED");
        postJson("/api/v1/contacts", mom, Map.of("userId", a.userId())).andExpect(status(200));
        JsonNode r2 = data(postJson("/api/v1/assistant/ask", a, Map.of("text", "call Mom")).andReturn());
        assertThat(r2.get("status").asText()).isEqualTo("NEEDS_CONFIRMATION");
        String confirmationId = r2.get("confirmationId").asText();
        // Another user cannot consume the confirmation
        postJson("/api/v1/assistant/confirm/" + confirmationId, mom).andExpect(status(404));
        JsonNode done = data(postJson("/api/v1/assistant/confirm/" + confirmationId, a).andExpect(status(200)).andReturn());
        assertThat(done.get("status").asText()).isEqualTo("DONE");
        assertThat(done.get("data").get("call").get("state").asText()).isEqualTo("RINGING");
        postJson("/api/v1/assistant/confirm/" + confirmationId, a).andExpect(status(409));   // single use
        postJson("/api/v1/calls/" + done.get("data").get("call").get("id").asText() + "/end", a);

        JsonNode shop = data(postJson("/api/v1/assistant/ask", a, Map.of("text", "add milk to my shopping list")).andReturn());
        assertThat(shop.get("status").asText()).isEqualTo("DONE");
        JsonNode lists = data(getAs("/api/v1/lists", a).andReturn());
        assertThat(lists.get("items").get(0).get("itemCount").asInt()).isEqualTo(1);

        JsonNode rem = data(postJson("/api/v1/assistant/ask", a, Map.of("text", "remind me at 6 PM to water the plants", "timezone", "Asia/Kolkata")).andReturn());
        assertThat(rem.get("status").asText()).isEqualTo("DONE");
        assertThat(data(getAs("/api/v1/reminders", a).andReturn()).get("items")).hasSize(1);

        JsonNode remView = data(getAs("/api/v1/reminders", a).andReturn()).get("items").get(0);
        assertThat(remView.get("kind").asText()).isEqualTo("REMINDER");
        assertThat(remView.get("recurrence").asText()).isEqualTo("NONE");
        assertThat(remView.get("at").asText()).endsWith("T18:00:00+05:30");
        assertThat(rem.get("actions")).hasSize(1);
        assertThat(rem.get("actions").get(0).get("ok").asBoolean()).isTrue();

        JsonNode mem = data(postJson("/api/v1/assistant/ask", a, Map.of("text", "remember that my locker code is 4321", "timezone", "Asia/Kolkata")).andReturn());
        assertThat(mem.get("status").asText()).isEqualTo("NEEDS_CAPABILITY");   // memory is opt-in: the app offers [Enable memory] and resends data.request
        assertThat(mem.get("capability").asText()).isEqualTo("memory");
        assertThat(mem.get("data").get("request").get("text").asText()).isEqualTo("remember that my locker code is 4321");
        JsonNode caps = data(getAs("/api/v1/assistant/capabilities", a).andReturn());
        assertThat(caps).anySatisfy(c -> { assertThat(c.get("id").asText()).isEqualTo("memory"); assertThat(c.get("enabled").asBoolean()).isFalse(); });
        putJson("/api/v1/memory/setting", a, Map.of("enabled", true)).andExpect(status(200));
        assertThat(data(postJson("/api/v1/assistant/ask", a, Map.of("text", "remember that my locker code is 4321")).andReturn()).get("status").asText()).isEqualTo("DONE");
        assertThat(data(getAs("/api/v1/memory/entries", a).andReturn()).get("items")).hasSize(1);
        assertThat(data(getAs("/api/v1/assistant/capabilities", a).andReturn())).anySatisfy(c -> { assertThat(c.get("id").asText()).isEqualTo("conversation_history"); assertThat(c.get("enabled").asBoolean()).isTrue(); });
        putJson("/api/v1/memory/setting", a, Map.of("enabled", false)).andExpect(status(200));
        assertThat(data(getAs("/api/v1/memory/entries", a).andReturn()).get("items")).isEmpty();   // opt-out deletes

        // Important dates: calendar date + yearly reminders at 09:00 local, visible through /reminders; delete cancels them
        JsonNode date = data(postJson("/api/v1/assistant/dates", a, Map.of("label", "Sister's birthday", "relation", "sister", "month", 8, "day", 14,
                "remindDaysBefore", java.util.List.of(1, 0), "timezone", "Asia/Kolkata")).andExpect(status(200)).andReturn());
        assertThat(date.path("year").isMissingNode() || date.path("year").isNull()).isTrue();   // never invented
        assertThat(date.get("reminders")).hasSize(2);
        assertThat(date.get("reminders").get(0).get("recurrence").asText()).isEqualTo("YEARLY");
        assertThat(date.get("reminders").get(0).get("at").asText()).contains("T09:00:00+05:30");
        assertThat(data(getAs("/api/v1/reminders", a).andReturn()).get("items")).hasSize(3);
        JsonNode updated = data(putJson("/api/v1/assistant/dates/" + date.get("id").asText(), a, Map.of("label", "Sister's birthday", "month", 8, "day", 15,
                "remindDaysBefore", java.util.List.of(0), "timezone", "Asia/Kolkata")).andExpect(status(200)).andReturn());
        assertThat(updated.get("day").asInt()).isEqualTo(15);
        assertThat(updated.get("reminders")).hasSize(1);
        assertThat(data(getAs("/api/v1/assistant/dates", a).andReturn())).hasSize(1);
        deleteAs("/api/v1/assistant/dates/" + date.get("id").asText(), a).andExpect(status(200));
        assertThat(data(getAs("/api/v1/assistant/dates", a).andReturn())).isEmpty();
        assertThat(data(getAs("/api/v1/reminders", a).andReturn()).get("items")).hasSize(1);

        // Status never presents the model as Exi's identity: it only appears under diagnostics
        JsonNode st = data(getAs("/api/v1/assistant/status", a).andReturn());
        assertThat(st.has("model")).isFalse();
        assertThat(st.get("enabled").asBoolean()).isFalse();

        assertThat(data(postJson("/api/v1/assistant/ask", a, Map.of("text", "wire money to Bob")).andReturn()).get("status").asText()).isEqualTo("UNSUPPORTED");
    }

    @Test
    void accountDeletionErasesEverythingAndSignInCancelsDuringGrace() throws Exception {
        Session a = signUp();
        Session b = signUp();
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andExpect(status(200));
        postJson("/api/v1/lists", a, Map.of("name", "Groceries")).andExpect(status(200));
        JsonNode export = data(getAs("/api/v1/users/me/export", a).andExpect(status(200)).andReturn());
        assertThat(export.get("contacts").get("contacts")).hasSize(1);
        assertThat(export.get("lists").get("shoppingLists")).hasSize(1);
        postJson("/api/v1/users/me/delete", a).andExpect(status(200));
        getAs("/api/v1/users/me", a).andExpect(status(401));
        Session again = signIn(a.phone(), a.deviceId());
        assertThat(again.userId()).isEqualTo(a.userId());
        assertThat(data(getAs("/api/v1/users/me", again).andReturn()).get("state").asText()).isEqualTo("ACTIVE");
    }
}
