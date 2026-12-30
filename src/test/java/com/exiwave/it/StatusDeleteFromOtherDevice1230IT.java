package com.exiwave.it;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** 30 Dec (owner: a status posted from ExiWave Web couldn't be deleted on the phone). */
class StatusDeleteFromOtherDevice1230IT extends AbstractIT {
    private static final String CT = "eyJ0IjoiaGkifQ==";

    @Test
    void postedOnWeb_deletedOnPhone() throws Exception {
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        // text
        String t = data(postJson("/api/v1/status", web, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS")).andExpect(status(200)).andReturn()).get("id").asText();
        deleteAs("/api/v1/status/" + t, phone).andExpect(status(200));
        // photo
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10, 0, 0, 0, 13};
        String tid = data(postJson("/api/v1/transfers", web, Map.of("purpose", "status", "fileName", "s.png", "contentType", "image/png", "size", png.length)).andExpect(status(200)).andReturn()).get("id").asText();
        mvc.perform(auth(put("/api/v1/transfers/" + tid + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(png), web)).andExpect(status(200));
        String p = data(postJson("/api/v1/status", web, Map.of("contentType", "image", "ciphertext", CT, "audience", "CONTACTS", "mediaTransferId", tid)).andExpect(status(200)).andReturn()).get("id").asText();
        assertThat(data(getAs("/api/v1/status/mine", phone).andExpect(status(200)).andReturn()).toString()).contains(p);
        deleteAs("/api/v1/status/" + p, phone).andExpect(status(200));
        assertThat(data(getAs("/api/v1/status/mine", phone).andReturn()).toString()).doesNotContain(p);
    }
}
