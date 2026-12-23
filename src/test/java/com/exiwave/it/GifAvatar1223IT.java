package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** 23 Dec (owner mockup "GIF ▶"): animated GIF profile photos are kept as GIFs, flagged on /users/me, served as image/gif. */
class GifAvatar1223IT extends AbstractIT {
    /** A real 2×2, 2-frame looping GIF. */
    static final byte[] GIF = java.util.Base64.getDecoder().decode(
            "R0lGODlhAgACAIAAAHw67f///yH/C05FVFNDQVBFMi4wAwEAAAAh+QQEMgAAACwAAAAAAgACAAACAkQBACH5BAQyAAAALAAAAAACAAIAAAICjAEAOw==");
    static final byte[] JPEG = { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F', 0, 1 };

    @Test
    void gifPhoto_keptAnimated_flagged_andSwitchesBackForAStillPhoto() throws Exception {
        Session a = signUp(), b = signUp();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
        assertThat(data(getAs("/api/v1/users/me", a).andReturn()).get("avatarAnimated").asBoolean()).isFalse();

        mvc.perform(auth(put("/api/v1/users/me/avatar").contentType(MediaType.IMAGE_GIF).content(GIF), a)).andExpect(status(200));
        JsonNode me = data(getAs("/api/v1/users/me", a).andReturn());
        assertThat(me.get("avatarAnimated").asBoolean()).isTrue();
        var served = mvc.perform(auth(get("/api/v1/users/" + a.userId() + "/avatar"), b)).andExpect(status(200)).andReturn().getResponse();
        assertThat(served.getContentType()).startsWith("image/gif");
        assertThat(served.getContentAsByteArray()).isEqualTo(GIF); // every frame kept

        // not really a GIF → refused
        mvc.perform(auth(put("/api/v1/users/me/avatar").contentType(MediaType.IMAGE_GIF).content(JPEG), a)).andExpect(status(415));
        // a still photo replaces it → no longer animated
        mvc.perform(auth(put("/api/v1/users/me/avatar").contentType(MediaType.IMAGE_JPEG).content(JPEG), a)).andExpect(status(200));
        assertThat(data(getAs("/api/v1/users/me", a).andReturn()).get("avatarAnimated").asBoolean()).isFalse();
    }
}
