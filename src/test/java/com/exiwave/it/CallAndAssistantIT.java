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
        post("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
        JsonNode call = data(post("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "VIDEO")).andExpect(status(200)).andReturn());
        String id = call.get("id").asText();
        assertThat(call.get("state").asText()).isEqualTo("RINGING");
        // A second call while one is live is refused; an outsider cannot signal or accept
        body(post("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andExpect(status(409)).andReturn());
        post("/api/v1/calls/" + id + "/signal", eve, Map.of("kind", "offer", "payload", "sdp")).andExpect(status(403));
        post("/api/v1/calls/" + id + "/accept", eve).andExpect(status(403));
        post("/api/v1/calls/" + id + "/accept", a).andExpect(status(403));
        post("/api/v1/calls/" + id + "/signal", a, Map.of("kind", "offer", "payload", "sdp-offer")).andExpect(status(200));
        JsonNode accepted = data(post("/api/v1/calls/" + id + "/accept", b).andExpect(status(200)).andReturn());
        assertThat(accepted.get("state").asText()).isEqualTo("ACCEPTED");
        post("/api/v1/calls/" + id + "/signal", b, Map.of("kind", "answer", "payload", "sdp-answer")).andExpect(status(200));
        post("/api/v1/calls/" + id + "/signal", b, Map.of("kind", "screen-share", "payload", "on")).andExpect(status(200));
        JsonNode connected = data(post("/api/v1/calls/" + id + "/connected", a).andExpect(status(200)).andReturn());
        assertThat(connected.get("state").asText()).isEqualTo("CONNECTED");
        assertThat(connected.get("screenShare").asBoolean()).isTrue();
        JsonNode ended = data(post("/api/v1/calls/" + id + "/end", b).andExpect(status(200)).andReturn());
        assertThat(ended.get("endReason").asText()).isEqualTo("COMPLETED");
        post("/api/v1/calls/" + id + "/signal", a, Map.of("kind", "ice-candidate", "payload", "x")).andExpect(status(409));
        assertThat(data(get("/api/v1/calls/history", a).andReturn()).get("items")).hasSize(1);
        get("/api/v1/calls/" + id, eve).andExpect(status(404));
        // Callee declines next time
        JsonNode second = data(post("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andReturn());
        assertThat(data(post("/api/v1/calls/" + second.get("id").asText() + "/decline", b).andReturn()).get("endReason").asText()).isEqualTo("DECLINED");
        // Callee goes DND: calls are refused at initiation
        patch("/api/v1/privacy/policy", b, Map.of("dndEnabled", true)).andExpect(status(200));
        post("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andExpect(status(403));
        JsonNode ice = data(get("/api/v1/calls/ice-servers", a).andReturn());
        assertThat(ice.get("iceServers").size()).isGreaterThanOrEqualTo(1);
    }

    @Test
    void assistantUsesNormalAuthorizationAndConfirmation() throws Exception {
        Session a = signUp();
        Session mom = signUp();
        patch("/api/v1/users/me", mom, Map.of("displayName", "Mom")).andExpect(status(200));
        // Not a contact yet: @exi cannot find her
        JsonNode r0 = data(post("/api/v1/assistant/ask", a, Map.of("text", "@exi call Mom", "timezone", "Asia/Kolkata")).andReturn());
        assertThat(r0.get("status").asText()).isEqualTo("NEEDS_CLARIFICATION");
        post("/api/v1/contacts", a, Map.of("userId", mom.userId(), "alias", "Mom")).andExpect(status(200));
        // Mom's call policy is CONTACTS_ONLY and she hasn't added A: policy blocks the call, assistant reports it honestly
        JsonNode r1 = data(post("/api/v1/assistant/ask", a, Map.of("text", "call Mom")).andReturn());
        assertThat(r1.get("status").asText()).isEqualTo("FAILED");
        post("/api/v1/contacts", mom, Map.of("userId", a.userId())).andExpect(status(200));
        JsonNode r2 = data(post("/api/v1/assistant/ask", a, Map.of("text", "call Mom")).andReturn());
        assertThat(r2.get("status").asText()).isEqualTo("NEEDS_CONFIRMATION");
        String confirmationId = r2.get("confirmationId").asText();
        // Another user cannot consume the confirmation
        post("/api/v1/assistant/confirm/" + confirmationId, mom).andExpect(status(404));
        JsonNode done = data(post("/api/v1/assistant/confirm/" + confirmationId, a).andExpect(status(200)).andReturn());
        assertThat(done.get("status").asText()).isEqualTo("DONE");
        assertThat(done.get("data").get("call").get("state").asText()).isEqualTo("RINGING");
        post("/api/v1/assistant/confirm/" + confirmationId, a).andExpect(status(409));   // single use
        post("/api/v1/calls/" + done.get("data").get("call").get("id").asText() + "/end", a);

        JsonNode shop = data(post("/api/v1/assistant/ask", a, Map.of("text", "add milk to my shopping list")).andReturn());
        assertThat(shop.get("status").asText()).isEqualTo("DONE");
        JsonNode lists = data(get("/api/v1/lists", a).andReturn());
        assertThat(lists.get("items").get(0).get("itemCount").asInt()).isEqualTo(1);

        JsonNode rem = data(post("/api/v1/assistant/ask", a, Map.of("text", "remind me at 6 PM to water the plants", "timezone", "Asia/Kolkata")).andReturn());
        assertThat(rem.get("status").asText()).isEqualTo("DONE");
        assertThat(data(get("/api/v1/reminders", a).andReturn()).get("items")).hasSize(1);

        JsonNode mem = data(post("/api/v1/assistant/ask", a, Map.of("text", "remember that my locker code is 4321")).andReturn());
        assertThat(mem.get("status").asText()).isEqualTo("FAILED");   // memory is opt-in
        put("/api/v1/memory/setting", a, Map.of("enabled", true)).andExpect(status(200));
        assertThat(data(post("/api/v1/assistant/ask", a, Map.of("text", "remember that my locker code is 4321")).andReturn()).get("status").asText()).isEqualTo("DONE");
        assertThat(data(get("/api/v1/memory/entries", a).andReturn()).get("items")).hasSize(1);
        put("/api/v1/memory/setting", a, Map.of("enabled", false)).andExpect(status(200));
        assertThat(data(get("/api/v1/memory/entries", a).andReturn()).get("items")).isEmpty();   // opt-out deletes

        assertThat(data(post("/api/v1/assistant/ask", a, Map.of("text", "wire money to Bob")).andReturn()).get("status").asText()).isEqualTo("UNSUPPORTED");
    }

    @Test
    void accountDeletionErasesEverythingAndSignInCancelsDuringGrace() throws Exception {
        Session a = signUp();
        Session b = signUp();
        post("/api/v1/contacts", a, Map.of("userId", b.userId())).andExpect(status(200));
        post("/api/v1/lists", a, Map.of("name", "Groceries")).andExpect(status(200));
        JsonNode export = data(get("/api/v1/users/me/export", a).andExpect(status(200)).andReturn());
        assertThat(export.get("contacts").get("contacts")).hasSize(1);
        assertThat(export.get("lists").get("shoppingLists")).hasSize(1);
        post("/api/v1/users/me/delete", a).andExpect(status(200));
        get("/api/v1/users/me", a).andExpect(status(401));
        Session again = signIn(a.phone(), a.deviceId());
        assertThat(again.userId()).isEqualTo(a.userId());
        assertThat(data(get("/api/v1/users/me", again).andReturn()).get("state").asText()).isEqualTo("ACTIVE");
    }
}
