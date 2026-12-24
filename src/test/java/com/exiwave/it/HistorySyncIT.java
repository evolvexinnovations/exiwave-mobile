package com.exiwave.it;

import com.exiwave.common.events.DomainEvents;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** The phone hands encrypted history to a newly linked web device; only that device can read it; it's deleted after import. */
@RecordApplicationEvents
class HistorySyncIT extends AbstractIT {
    @Autowired ApplicationEvents events;

    @Test
    void phoneToNewWebDevice_ownerOnly_deletedAfterImport() throws Exception {
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        Session stranger = signUp();

        // can't target someone else's device, or yourself
        postJson("/api/v1/history-sync", stranger, Map.of("toDeviceId", web.deviceId(), "sealedKey", "k", "totalChunks", 1, "totalBytes", 3)).andExpect(status(404));
        postJson("/api/v1/history-sync", phone, Map.of("toDeviceId", phone.deviceId(), "sealedKey", "k", "totalChunks", 1, "totalBytes", 3)).andExpect(status(400));

        JsonNode s = data(postJson("/api/v1/history-sync", phone, Map.of("toDeviceId", web.deviceId(), "sealedKey", "sealed-for-web", "totalChunks", 2, "totalBytes", 6)).andExpect(status(200)).andReturn());
        String id = s.get("id").asText();
        mvc.perform(auth(put("/api/v1/history-sync/" + id + "/chunks/0").contentType(MediaType.APPLICATION_OCTET_STREAM).content(new byte[]{1, 2, 3}), phone)).andExpect(status(200));
        // not complete until every part is there; the web device can't see it yet
        postJson("/api/v1/history-sync/" + id + "/complete", phone).andExpect(status(409));
        assertThat(data(getAs("/api/v1/history-sync/incoming", web).andReturn())).isEmpty();
        mvc.perform(auth(put("/api/v1/history-sync/" + id + "/chunks/5").contentType(MediaType.APPLICATION_OCTET_STREAM).content(new byte[]{9}), phone)).andExpect(status(400));
        mvc.perform(auth(put("/api/v1/history-sync/" + id + "/chunks/1").contentType(MediaType.APPLICATION_OCTET_STREAM).content(new byte[]{4, 5, 6}), phone)).andExpect(status(200));
        events.clear();
        postJson("/api/v1/history-sync/" + id + "/complete", phone).andExpect(status(200));
        assertThat(events.stream(DomainEvents.RealtimeFrame.class).filter(f -> "history-sync.ready".equals(f.type())))
                .extracting(DomainEvents.RealtimeFrame::deviceId).containsExactly(web.deviceId());

        JsonNode incoming = data(getAs("/api/v1/history-sync/incoming", web).andExpect(status(200)).andReturn());
        assertThat(incoming).hasSize(1);
        assertThat(incoming.get(0).get("sealedKey").asText()).isEqualTo("sealed-for-web");
        byte[] c1 = mvc.perform(auth(get("/api/v1/history-sync/" + id + "/chunks/1"), web)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(c1).containsExactly(4, 5, 6);
        // the phone itself and strangers can't download
        mvc.perform(auth(get("/api/v1/history-sync/" + id + "/chunks/0"), phone)).andExpect(status(404));
        mvc.perform(auth(get("/api/v1/history-sync/" + id + "/chunks/0"), stranger)).andExpect(status(404));
        assertThat(data(getAs("/api/v1/history-sync/incoming", phone).andReturn())).isEmpty();

        deleteAs("/api/v1/history-sync/" + id, web).andExpect(status(200));
        assertThat(data(getAs("/api/v1/history-sync/incoming", web).andReturn())).isEmpty();
        mvc.perform(auth(get("/api/v1/history-sync/" + id + "/chunks/0"), web)).andExpect(status(404));
    }

    @Test
    void webAsksThePhoneToSendHistoryAgain_onlyPhonesAreAsked() throws Exception {
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        events.clear();
        JsonNode r = data(postJson("/api/v1/history-sync/request", web).andExpect(status(200)).andReturn());
        assertThat(r.get("asked").asInt()).isEqualTo(1);
        assertThat(events.stream(DomainEvents.RealtimeFrame.class).filter(f -> "history-sync.request".equals(f.type())))
                .extracting(DomainEvents.RealtimeFrame::deviceId).containsExactly(phone.deviceId());
        assertThat(events.stream(DomainEvents.RealtimeFrame.class).filter(f -> "history-sync.request".equals(f.type())).findFirst().orElseThrow().payload())
                .isEqualTo(Map.of("deviceId", web.deviceId().toString()));
    }

    @Test
    void linkApproval_returnsTheNewDeviceId() throws Exception {
        Session phone = signUp();
        JsonNode start = data(postJson("/api/v1/link/start", null, Map.of()).andExpect(status(200)).andReturn());
        JsonNode ok = data(postJson("/api/v1/link/approve", phone, Map.of("code", start.get("code").asText())).andExpect(status(200)).andReturn());
        assertThat(ok.get("deviceId").asText()).isNotBlank();
    }
}
