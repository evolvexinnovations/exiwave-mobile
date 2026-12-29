package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.NotificationService;
import com.exiwave.notifications.PushOutbox;
import com.exiwave.notifications.push.PushProvider;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.when;

/**
 * 28 Dec (owner: "push notifications are not working properly for messages or any kind of activities", mobile).
 * The provider's receipt is fetched for each sent push and kept; DeviceNotRegistered stops pushes to that token;
 * GET /notifications/push-log shows a person their own recent pushes and what became of them.
 */
class PushReceipts1228IT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;
    @Autowired NotificationService notifications;
    @MockitoBean PushProvider provider;

    private PushOutbox sent(Session s, String type, String ticket) {
        Instant then = Instant.now().minus(3, ChronoUnit.MINUTES);
        PushOutbox o = new PushOutbox(s.userId(), s.deviceId(), type, "rc-" + UUID.randomUUID(), "{}", true, then);
        o.sent(ticket, then);
        return outbox.save(o);
    }

    @Test
    void receiptsAreRecordedAndAnUnregisteredPhoneStopsGettingPushes() throws Exception {
        when(provider.send(anyList())).thenReturn(List.of());
        Session a = signUp(), b = signUp();
        putJson("/api/v1/devices/me/push-token", a, Map.of("pushToken", "ExponentPushToken[rc-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
        String ok = "t-" + UUID.randomUUID(), bad = "t-" + UUID.randomUUID(), later = "t-" + UUID.randomUUID();
        PushOutbox o1 = sent(a, "message.new", ok), o2 = sent(a, "group.added", bad), o3 = sent(a, "status.like", later);
        sent(b, "message.new", "t-" + UUID.randomUUID());
        when(provider.receipts(any())).thenReturn(Map.of(ok, new PushProvider.Receipt("ok", null),
                bad, new PushProvider.Receipt("error", "DeviceNotRegistered")));

        notifications.checkReceiptsBatch();

        assertThat(outbox.findById(o1.getId()).orElseThrow().getReceiptStatus()).isEqualTo("ok");
        PushOutbox r2 = outbox.findById(o2.getId()).orElseThrow();
        assertThat(r2.getReceiptStatus()).isEqualTo("error");
        assertThat(r2.getReceiptError()).isEqualTo("DeviceNotRegistered");
        assertThat(outbox.findById(o3.getId()).orElseThrow().getReceiptStatus()).as("no receipt yet: asked again later").isNull();

        JsonNode devs = data(getAs("/api/v1/devices", a).andExpect(status(200)).andReturn());
        assertThat(devs.get(0).get("pushEnabled").asBoolean()).as("token marked unusable").isFalse();

        JsonNode log = data(getAs("/api/v1/notifications/push-log", a).andExpect(status(200)).andReturn());
        assertThat(log).hasSize(3);
        assertThat(log.findValuesAsText("type")).containsExactlyInAnyOrder("message.new", "group.added", "status.like");
        assertThat(log.findValuesAsText("receiptError")).contains("DeviceNotRegistered");
        assertThat(log.toString()).doesNotContain("data_json").doesNotContain(ok); // no payload, no ticket
    }
}
