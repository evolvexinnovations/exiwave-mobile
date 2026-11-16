package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** A recipient's phone finishing an attachment must not delete it before their linked web device has it. */
class TransferAllDevicesIT extends AbstractIT {
    @Test
    void relayCopyStaysUntilEveryRecipientDeviceHasIt() throws Exception {
        Session sender = signUp();
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        byte[] bytes = "hello attachment".getBytes();

        JsonNode t = data(postJson("/api/v1/transfers", sender, Map.of("recipientUserId", phone.userId(), "fileName", "a.txt", "contentType", "text/plain", "size", bytes.length)).andExpect(status(200)).andReturn());
        String id = t.get("id").asText();
        mvc.perform(auth(put("/api/v1/transfers/" + id + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(bytes), sender)).andExpect(status(200));

        // The phone downloads and completes: the web device can still fetch it.
        mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), phone)).andExpect(status(200));
        postJson("/api/v1/transfers/" + id + "/complete", phone).andExpect(status(200));
        byte[] onWeb = mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), web)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(onWeb).isEqualTo(bytes);

        // The last device finishing removes the relay copy.
        postJson("/api/v1/transfers/" + id + "/complete", web).andExpect(status(200));
        JsonNode after = data(getAs("/api/v1/transfers/" + id, phone).andExpect(status(200)).andReturn());
        assertThat(after.get("state").asText()).isEqualTo("COMPLETED");
        mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), web)).andExpect(status(409));
    }

    @Test
    void singleDeviceRecipient_completeDeletesAtOnce() throws Exception {
        Session sender = signUp();
        Session rec = signUp();
        byte[] bytes = "x".getBytes();
        JsonNode t = data(postJson("/api/v1/transfers", sender, Map.of("recipientUserId", rec.userId(), "fileName", "b.txt", "contentType", "text/plain", "size", bytes.length)).andExpect(status(200)).andReturn());
        String id = t.get("id").asText();
        mvc.perform(auth(put("/api/v1/transfers/" + id + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(bytes), sender)).andExpect(status(200));
        mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), rec)).andExpect(status(200));
        postJson("/api/v1/transfers/" + id + "/complete", rec).andExpect(status(200));
        assertThat(data(getAs("/api/v1/transfers/" + id, rec).andReturn()).get("state").asText()).isEqualTo("COMPLETED");
    }

    /** Sent from my phone, opened on my own ExiWave Web: the recipient finishing first must not delete it (stickers / GIFs said "not ready"). */
    @Test
    void sendersOtherDevicesStillGetIt() throws Exception {
        Session senderPhone = signUp();
        Session senderWeb = signIn(senderPhone.phone(), null, "WEB");
        Session rec = signUp();
        byte[] bytes = "sticker bytes".getBytes();
        JsonNode t = data(postJson("/api/v1/transfers", senderPhone, Map.of("recipientUserId", rec.userId(), "fileName", "sticker_1.webp", "contentType", "image/webp", "size", bytes.length)).andExpect(status(200)).andReturn());
        String id = t.get("id").asText();
        mvc.perform(auth(put("/api/v1/transfers/" + id + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(bytes), senderPhone)).andExpect(status(200));

        // The recipient (one phone) downloads and completes — before the sender's web has fetched it.
        mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), rec)).andExpect(status(200));
        postJson("/api/v1/transfers/" + id + "/complete", rec).andExpect(status(200));
        assertThat(data(getAs("/api/v1/transfers/" + id, rec).andReturn()).get("state").asText()).isEqualTo("READY");

        byte[] onSenderWeb = mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), senderWeb)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(onSenderWeb).isEqualTo(bytes);
    }
}
