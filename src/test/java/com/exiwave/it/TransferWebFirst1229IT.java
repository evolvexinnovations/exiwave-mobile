package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * 29 Dec: ExiWave Web now downloads a received attachment in the background and says "done" straight away — often
 * BEFORE the phone has it. The phone must still get it; the copy goes only when both have it.
 */
class TransferWebFirst1229IT extends AbstractIT {
    @Test
    void webSaysDoneFirst_phoneStillGetsIt_thenGone() throws Exception {
        Session sender = signUp();
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        byte[] bytes = "photo bytes".getBytes();

        JsonNode t = data(postJson("/api/v1/transfers", sender, Map.of("recipientUserId", phone.userId(), "fileName", "p.jpg", "contentType", "image/jpeg", "size", bytes.length)).andExpect(status(200)).andReturn());
        String id = t.get("id").asText();
        mvc.perform(auth(put("/api/v1/transfers/" + id + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(bytes), sender)).andExpect(status(200));

        // the web (background download) fetches and says done first
        mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), web)).andExpect(status(200));
        postJson("/api/v1/transfers/" + id + "/complete", web).andExpect(status(200));
        // the phone, later, still gets the whole file
        byte[] onPhone = mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), phone)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(onPhone).isEqualTo(bytes);
        postJson("/api/v1/transfers/" + id + "/complete", phone).andExpect(status(200));
        // both have it → the relay copy is gone
        mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), phone)).andExpect(status(409));
    }
}
