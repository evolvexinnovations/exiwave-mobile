package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * QA TC-151 (30 Nov) against real Postgres (Flyway V64 included), with storage OFF as in the default
 * config: the app learns the limits, small status media still use the relay, oversized ones are refused
 * with 413 (the app then compresses), and large-upload endpoints refuse relay transfers.
 */
class StatusVideoUploadIT extends AbstractIT {
    @Test
    void limits_relayPath_andRefusals_whenStorageIsOff() throws Exception {
        Session a = signUp();
        JsonNode limits = data(getAs("/api/v1/transfers/limits", a).andExpect(status(200)).andReturn());
        long relay = limits.get("relayMaxBytes").asLong();
        assertThat(relay).isEqualTo(26_214_400L);
        assertThat(limits.get("statusVideoMaxBytes").asLong()).isEqualTo(relay);   // storage off: same as the relay

        byte[] bytes = new byte[2048];
        JsonNode t = data(postJson("/api/v1/transfers", a, Map.of("purpose", "status", "fileName", "status.bin", "contentType", "application/octet-stream", "size", bytes.length))
                .andExpect(status(200)).andReturn());
        assertThat(t.get("storage").asText()).isEqualTo("relay");
        String id = t.get("id").asText();
        mvc.perform(auth(put("/api/v1/transfers/" + id + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(bytes), a)).andExpect(status(200));
        JsonNode link = data(getAs("/api/v1/transfers/" + id + "/link", a).andExpect(status(200)).andReturn());
        assertThat(link.get("url") == null || link.get("url").isNull()).isTrue();                 // relay: no direct link (non-null JSON omits it)
        byte[] back = mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), a)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(back).hasSize(bytes.length);

        // Part upload endpoints only for large transfers.
        postJson("/api/v1/transfers/" + id + "/parts", a).andExpect(status(400));

        // Above the relay limit with storage off: 413 (the app compresses to the relay limit instead).
        postJson("/api/v1/transfers", a, Map.of("purpose", "status", "fileName", "status.bin", "contentType", "application/octet-stream", "size", relay + 1))
                .andExpect(status(413));
        // Someone else can't see the transfer or get a link.
        getAs("/api/v1/transfers/" + id + "/link", signUp()).andExpect(status(404));
    }
}
