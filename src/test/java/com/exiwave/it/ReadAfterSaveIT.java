package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The app acks PERSISTED as soon as a message is saved on the phone (so it is never re-sent) and READ
 * later, when the chat is opened. The read receipt must still reach the sender after that save.
 */
class ReadAfterSaveIT extends AbstractIT {
    private static final String CT = Base64.getEncoder().encodeToString("opaque-ciphertext".getBytes());

    private static List<String> receiptStates(JsonNode sync, String envelopeId) {
        List<String> out = new ArrayList<>();
        for (JsonNode e : sync.get("envelopes")) {
            if (!"receipt".equals(e.get("contentType").asText())) continue;
            String json = new String(Base64.getDecoder().decode(e.get("ciphertext").asText()));
            if (json.contains(envelopeId)) out.add(json.replaceAll(".*\"state\":\"([A-Z]+)\".*", "$1"));
        }
        return out;
    }

    @Test
    void savedThenReadLater_senderGetsBothReceipts_andNothingIsResent() throws Exception {
        Session a = signUp();
        Session b = signUp();
        JsonNode sent = data(postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId(), "clientMessageId", "save-then-read", "contentType", "text", "ciphertext", CT)).andExpect(status(200)).andReturn());
        String envelopeId = sent.get("envelopeId").asText();

        JsonNode first = data(getAs("/api/v1/messages/sync", b).andExpect(status(200)).andReturn());
        assertThat(first.get("envelopes")).hasSize(1);
        postJson("/api/v1/messages/ack", b, Map.of("acks", List.of(Map.of("envelopeId", envelopeId, "state", "PERSISTED")))).andExpect(status(200));
        assertThat(data(getAs("/api/v1/messages/sync", b).andReturn()).get("envelopes")).isEmpty();

        // Saved but unread: the record stays, so a retry is still recognised as the same message.
        JsonNode dup = data(postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId(), "clientMessageId", "save-then-read", "contentType", "text", "ciphertext", CT)).andExpect(status(200)).andReturn());
        assertThat(dup.get("duplicate").asBoolean()).isTrue();

        // Later the chat is opened: READ is accepted and the sender hears about it.
        JsonNode read = data(postJson("/api/v1/messages/ack", b, Map.of("acks", List.of(Map.of("envelopeId", envelopeId, "state", "READ")))).andExpect(status(200)).andReturn());
        assertThat(read.get("applied").asInt()).isEqualTo(1);
        JsonNode receipts = data(getAs("/api/v1/messages/sync", a).andReturn());
        assertThat(receiptStates(receipts, envelopeId)).containsExactlyInAnyOrder("PERSISTED", "READ");
        assertThat(data(getAs("/api/v1/messages/sync", b).andReturn()).get("envelopes")).isEmpty();

        // Read everywhere now: the server record is gone (a retry is a new message again).
        JsonNode after = data(postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId(), "clientMessageId", "save-then-read", "contentType", "text", "ciphertext", CT)).andExpect(status(200)).andReturn());
        assertThat(after.get("duplicate").asBoolean()).isFalse();
    }
}
