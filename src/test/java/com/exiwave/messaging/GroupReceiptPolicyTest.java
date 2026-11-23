package com.exiwave.messaging;

import com.exiwave.groups.GroupMembershipQuery.GroupPrivacy;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What the sender may learn about one recipient's transition — the single decision used for every receipt. */
class GroupReceiptPolicyTest {
    private static final Instant NOW = Instant.parse("2026-10-28T10:00:00Z");
    private final UUID reader = UUID.randomUUID();
    private final MessageEnvelope groupEnv = new MessageEnvelope(UUID.randomUUID(), UUID.randomUUID(), "c1", "GROUP", null, UUID.randomUUID(),
            "text", null, new byte[]{1}, 1, NOW, NOW.plusSeconds(60));
    private final MessageEnvelope directEnv = new MessageEnvelope(UUID.randomUUID(), UUID.randomUUID(), "c2", "DIRECT", reader, null,
            "text", null, new byte[]{1}, 2, NOW, NOW.plusSeconds(60));

    private static GroupPrivacy gp(boolean report, boolean ts, boolean delivery) { return new GroupPrivacy(report, report, report && ts, delivery, true, true); }

    private Map<String, Object> r(MessageEnvelope e, DeliveryState s, DeliveryState before, boolean personal, GroupPrivacy p) {
        return MessagingService.receiptFor(e, reader, s, before, NOW, personal, p);
    }

    @Test
    void defaultGroup_reportsReadersWithTime_likeWhatsApp() {
        GroupPrivacy defaults = GroupPrivacy.DEFAULTS;
        assertThat(defaults.collectReads()).isTrue();
        assertThat(defaults.reportReads()).isTrue();
        assertThat(defaults.readTimestamps()).isTrue();
        Map<String, Object> m = r(groupEnv, DeliveryState.READ, DeliveryState.PERSISTED, true, defaults);
        assertThat(m).containsEntry("state", "READ").containsEntry("recipientId", reader.toString()).containsEntry("at", NOW.toString());
    }

    @Test
    void groupWithReadsOff_neverReportsReaders() {
        GroupPrivacy off = gp(false, false, true);
        assertThat(r(groupEnv, DeliveryState.READ, DeliveryState.PERSISTED, true, off)).isNull();
        Map<String, Object> m = r(groupEnv, DeliveryState.READ, DeliveryState.DELIVERED, true, off);
        assertThat(m).isNotNull();
        assertThat(m.get("state")).as("downgraded, no reader identity for READ").isEqualTo("PERSISTED");
    }

    @Test
    void groupReportingOn_butTimestampsOff_hidesTime() {
        Map<String, Object> m = r(groupEnv, DeliveryState.READ, DeliveryState.PERSISTED, true, gp(true, false, true));
        assertThat(m.get("state")).isEqualTo("READ");
        assertThat(m).doesNotContainKey("at");
    }

    @Test
    void groupReportingAndTimestampsOn_includesTime() {
        Map<String, Object> m = r(groupEnv, DeliveryState.READ, DeliveryState.PERSISTED, true, gp(true, true, true));
        assertThat(m).containsEntry("state", "READ").containsEntry("at", NOW.toString());
    }

    @Test
    void personalOptOut_beatsGroupSetting() {
        assertThat(r(groupEnv, DeliveryState.READ, DeliveryState.PERSISTED, false, gp(true, true, true))).isNull();
        assertThat(r(directEnv, DeliveryState.READ, DeliveryState.PERSISTED, false, null)).isNull();
    }

    @Test
    void deliveryInfoOff_hidesDeliveredAndPersisted_butIndependentOfReads() {
        assertThat(r(groupEnv, DeliveryState.DELIVERED, DeliveryState.QUEUED, true, gp(false, false, false))).isNull();
        assertThat(r(groupEnv, DeliveryState.PERSISTED, DeliveryState.DELIVERED, true, gp(false, false, false))).isNull();
        assertThat(r(groupEnv, DeliveryState.READ, DeliveryState.PERSISTED, true, gp(true, false, false)).get("state")).isEqualTo("READ");
        assertThat(r(groupEnv, DeliveryState.DELIVERED, DeliveryState.QUEUED, true, gp(false, false, true)).get("state")).isEqualTo("DELIVERED");
    }

    @Test
    void directChats_followTheirOwnPolicy() {
        Map<String, Object> m = r(directEnv, DeliveryState.READ, DeliveryState.PERSISTED, true, null);
        assertThat(m).containsEntry("state", "READ").containsKey("at");
        assertThat(r(directEnv, DeliveryState.DELIVERED, DeliveryState.QUEUED, true, null).get("state")).isEqualTo("DELIVERED");
        assertThat(r(directEnv, DeliveryState.DELIVERED, DeliveryState.DELIVERED, true, null)).as("duplicate").isNull();
    }
}
