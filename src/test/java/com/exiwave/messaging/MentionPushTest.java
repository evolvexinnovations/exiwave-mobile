package com.exiwave.messaging;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Row 127 (23 Nov 2026): only the @mentioned members get a "mention" push; "@All" mentions everyone. */
class MentionPushTest {
    private final UUID a = UUID.randomUUID(), b = UUID.randomUUID(), c = UUID.randomUUID(), outsider = UUID.randomUUID();
    private final List<UUID> recipients = List.of(a, b, c);

    @Test
    void onlyMentionedRecipients() {
        assertThat(MessagingService.mentionedRecipients(List.of(b), null, recipients, "text")).containsExactly(b);
        assertThat(MessagingService.mentionedRecipients(List.of(b, outsider), false, recipients, "text")).as("non-recipients ignored").containsExactly(b);
        assertThat(MessagingService.mentionedRecipients(null, null, recipients, "text")).isEmpty();
        assertThat(MessagingService.mentionedRecipients(List.of(), null, recipients, "media")).isEmpty();
    }

    @Test
    void mentionAll_isEveryRecipient() {
        assertThat(MessagingService.mentionedRecipients(null, true, recipients, "text")).containsExactlyInAnyOrder(a, b, c);
    }

    @Test
    void controlsNeverMention() {
        assertThat(MessagingService.mentionedRecipients(List.of(a), true, recipients, "reaction")).isEmpty();
        assertThat(MessagingService.mentionedRecipients(List.of(a), null, recipients, "timer")).isEmpty();
    }

    @Test
    void requestJson_withAndWithoutMentions() throws Exception {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        UUID g = UUID.randomUUID();
        var withM = mapper.readValue("{\"groupId\":\"" + g + "\",\"clientMessageId\":\"c1\",\"contentType\":\"text\",\"ciphertext\":\"AQ==\",\"mentions\":[\"" + b + "\"],\"mentionAll\":true}",
                com.exiwave.messaging.dto.MessagingDtos.SendGroupRequest.class);
        assertThat(withM.mentions()).containsExactly(b);
        assertThat(withM.mentionAll()).isTrue();
        var old = mapper.readValue("{\"groupId\":\"" + g + "\",\"clientMessageId\":\"c2\",\"contentType\":\"text\",\"ciphertext\":\"AQ==\"}",
                com.exiwave.messaging.dto.MessagingDtos.SendGroupRequest.class);
        assertThat(old.mentions()).isNull();
        assertThat(old.mentionAll()).isNull();
        assertThat(old.groupId()).isEqualTo(g);
    }

    @Test
    void pushDataFlagsTheMention() {
        Instant now = Instant.parse("2026-11-23T10:00:00Z");
        UUID group = UUID.randomUUID();
        MessageEnvelope env = new MessageEnvelope(a, UUID.randomUUID(), "c1", "GROUP", null, group, "text", null, new byte[]{1}, 1L, now, now.plusSeconds(60));
        assertThat(MessagingService.pushData(env, true)).containsEntry("mention", "1").containsEntry("groupId", group.toString())
                .containsEntry("conversationType", "GROUP").containsEntry("envelopeId", env.getId().toString());
        assertThat(MessagingService.pushData(env, false)).doesNotContainKey("mention").hasSize(4);
    }
}
