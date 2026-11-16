package com.exiwave.notifications.push;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import static org.assertj.core.api.Assertions.assertThat;

class ExpoPushProviderTest {
    @Test
    void personalGroupAndCommunityPushesUseDistinctChannelsAndSounds() {
        Map<String, String> direct = Map.of("conversationType", "DIRECT");
        Map<String, String> group = Map.of("conversationType", "GROUP");
        assertThat(ExpoPushProvider.channel("message.new", direct)).isEqualTo("messages-v2");
        assertThat(ExpoPushProvider.channel("message.new", group)).isEqualTo("groups-v2");
        assertThat(ExpoPushProvider.channel("group.invite", Map.of())).isEqualTo("groups-v2");
        assertThat(ExpoPushProvider.channel("circle.invite", Map.of())).isEqualTo("communities-v2");
        assertThat(ExpoPushProvider.channel("call.incoming", Map.of())).isEqualTo("calls-v3");
        assertThat(ExpoPushProvider.sound("message.new", direct)).isEqualTo("personal.wav");
        assertThat(ExpoPushProvider.sound("message.new", group)).isEqualTo("group.wav");
        assertThat(ExpoPushProvider.sound("circle.invite", Map.of())).isEqualTo("community.wav");
        assertThat(ExpoPushProvider.sound("call.cancelled", Map.of())).isNull();
        assertThat(ExpoPushProvider.title("message.new", group)).isEqualTo("New group message");
        assertThat(ExpoPushProvider.title("message.new", direct)).isEqualTo("New message");
    }

    @Test
    void statusLikeIsAGenericDefaultChannelPush() {
        Map<String, String> data = Map.of("statusId", "s1", "likerId", "u1");
        assertThat(ExpoPushProvider.title("status.like", data)).isEqualTo("Status liked");
        assertThat(ExpoPushProvider.bodyFor("status.like")).isEqualTo("Someone liked your status.");
        assertThat(ExpoPushProvider.channel("status.like", data)).isEqualTo("default");
        assertThat(ExpoPushProvider.sound("status.like", data)).isEqualTo("default");
        // Silent companion: ids only, so the phone can show "Neetha liked your status" from its own contacts.
        Map<String, Object> wake = ExpoPushProvider.wakeUp(new PushProvider.PushMessage("o3", "tok", "status.like", data, false));
        assertThat(wake).containsEntry("to", "tok").containsEntry("_contentAvailable", true).containsEntry("priority", "high");
        assertThat(wake).doesNotContainKeys("title", "body", "sound", "channelId");
        assertThat(wake.get("data")).isEqualTo(Map.of("type", "status.like.name", "statusId", "s1", "likerId", "u1"));
    }

    @Test
    void chatMessagePushGetsASilentWakeUpWithIdsOnly() {
        var m = new PushProvider.PushMessage("o1", "tok", "message.new",
                Map.of("envelopeId", "e1", "senderId", "s1", "conversationType", "DIRECT", "groupId", ""), true);
        Map<String, Object> wake = ExpoPushProvider.wakeUp(m);
        assertThat(wake).containsEntry("to", "tok").containsEntry("_contentAvailable", true).containsEntry("priority", "high");
        assertThat(wake).doesNotContainKeys("title", "body", "sound", "channelId");
        assertThat(wake.get("data")).isEqualTo(Map.of("type", "message.sync", "envelopeId", "e1", "senderId", "s1",
                "conversationType", "DIRECT", "groupId", "", "shown", "1"));
        assertThat(ExpoPushProvider.wakeUp(new PushProvider.PushMessage("o2", "tok", "call.incoming", Map.of(), true))).isNull();
    }

    @Test
    void wakeUpsDoNotShiftTicketsAndRequestsStayWithinExpoLimit() throws Exception {
        ObjectMapper json = new ObjectMapper();
        List<Integer> requestSizes = new ArrayList<>();
        List<String> seenTypes = new ArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            JsonNode req = json.readTree(ex.getRequestBody());
            synchronized (requestSizes) { requestSizes.add(req.size()); }
            StringBuilder out = new StringBuilder("{\"data\":[");
            for (int i = 0; i < req.size(); i++) {
                String type = req.get(i).path("data").path("type").asText();
                synchronized (seenTypes) { seenTypes.add(type); }
                String to = req.get(i).path("to").asText();
                if (i > 0) out.append(',');
                // The visible push for token "dead" is rejected; its wake-up "succeeds" — must not leak into the result.
                out.append("dead".equals(to) && !"message.sync".equals(type)
                        ? "{\"status\":\"error\",\"details\":{\"error\":\"DeviceNotRegistered\"}}"
                        : "{\"status\":\"ok\",\"id\":\"" + type + ":" + to + "\"}");
            }
            byte[] b = out.append("]}").toString().getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        server.start();
        try {
            ExiWaveProperties props = mock(ExiWaveProperties.class, Answers.RETURNS_DEEP_STUBS);
            when(props.push().expo().url()).thenReturn("http://127.0.0.1:" + server.getAddress().getPort() + "/push");
            when(props.push().expo().accessToken()).thenReturn(null);
            ExpoPushProvider provider = new ExpoPushProvider(props);

            List<PushProvider.PushMessage> batch = new ArrayList<>();
            IntStream.range(0, 99).forEach(i -> batch.add(new PushProvider.PushMessage("o" + i, "t" + i, "message.new",
                    Map.of("envelopeId", "e" + i, "conversationType", "DIRECT"), true)));
            batch.add(new PushProvider.PushMessage("odead", "dead", "message.new", Map.of("envelopeId", "ex", "conversationType", "DIRECT"), true));
            batch.add(new PushProvider.PushMessage("ocall", "tc", "call.missed", Map.of(), true));
            batch.add(new PushProvider.PushMessage("omuted", "tm", "message.sync", Map.of("envelopeId", "em"), true));

            List<PushProvider.PushResult> results = provider.send(batch);

            assertThat(results).hasSize(102);
            assertThat(requestSizes).allMatch(n -> n <= ExpoPushProvider.EXPO_MAX_PER_REQUEST);
            assertThat(requestSizes.stream().mapToInt(Integer::intValue).sum()).isEqualTo(202); // 100 visible + 100 wake-ups + 1 call + 1 muted (wake-up only)
            assertThat(seenTypes.stream().filter("message.sync"::equals).count()).isEqualTo(101);
            assertThat(results.get(0).ticket()).isEqualTo("message.new:t0");
            assertThat(results.get(98).ticket()).isEqualTo("message.new:t98");
            assertThat(results.get(99).outcome()).isEqualTo(PushProvider.Outcome.INVALID_TOKEN);
            assertThat(results.get(100).ticket()).isEqualTo("call.missed:tc");
            assertThat(results.get(101).ticket()).isEqualTo("message.sync:tm");
        } finally {
            server.stop(0);
        }
    }
}
