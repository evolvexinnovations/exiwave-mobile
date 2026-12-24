package com.exiwave.it;

import com.exiwave.stickers.StickerService;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * 24 Dec (tester rows 35–38): My Stickers is one list for my phone and my browsers — favourite GIFs / emoji stickers
 * and pictures I made — owner-only, with the phone's ids (emoji_…, sha_…, gif_…).
 */
class MyStickersIT extends AbstractIT {

    private static final String BASE = "/api/v1/stickers/mine";
    /** A real 1×1 WebP. */
    private static final byte[] WEBP = java.util.Base64.getDecoder().decode("UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=");

    private JsonNode items(Session s) throws Exception { return data(getAs(BASE, s).andExpect(status(200)).andReturn()).get("items"); }

    @Test
    void favouritesAndCreatedStickersAreSharedByMyDevices_andPrivate() throws Exception {
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        Session other = signUp();

        // a GIF favourited on the phone
        Map<String, Object> gif = Map.of("id", "abc123", "url", "https://giphy.com/gifs/abc123", "previewUrl", "https://media.giphy.com/media/abc123/200w.webp",
                "gifUrl", "https://media.giphy.com/media/abc123/giphy.webp", "gifMime", "image/webp", "width", 200, "height", 150, "title", "Party");
        mvc.perform(auth(put(BASE + "/{key}", "gif_abc123"), phone).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("kind", "GIF", "gif", gif, "favourite", true, "createdByMe", false)))).andExpect(status(200));
        // an emoji sticker favourited on the web
        mvc.perform(auth(put(BASE + "/{key}", "emoji_😂"), web).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("kind", "EMOJI", "emoji", "😂", "favourite", true, "createdByMe", false)))).andExpect(status(200));
        // a sticker I made on the web (picture; id = hash of the bytes, like the phone's)
        String key = StickerService.keyFor(WEBP);
        JsonNode made = data(mvc.perform(auth(put(BASE + "/{key}/image", key), web).param("mime", "image/webp").param("createdByMe", "true").param("favourite", "false")
                .param("width", "512").param("height", "512").contentType(MediaType.APPLICATION_OCTET_STREAM).content(WEBP)).andExpect(status(200)).andReturn());
        assertThat(made.get("kind").asText()).isEqualTo("IMAGE");
        assertThat(made.get("createdByMe").asBoolean()).isTrue();

        // the phone sees all three, newest first; the picture downloads
        JsonNode list = items(phone);
        assertThat(list).hasSize(3);
        assertThat(list.get(0).get("key").asText()).isEqualTo(key);
        assertThat(list.toString()).contains("gif_abc123").contains("emoji_😂").contains("media.giphy.com");
        byte[] img = mvc.perform(auth(get(BASE + "/{key}/image", key), phone)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(img).isEqualTo(WEBP);

        // un-favourite from the phone → the web sees it
        mvc.perform(auth(patch(BASE + "/{key}", "gif_abc123"), phone).contentType(MediaType.APPLICATION_JSON).content("{\"favourite\":false}")).andExpect(status(200));
        JsonNode g = null;
        for (JsonNode n : items(web)) if (n.get("key").asText().equals("gif_abc123")) g = n;
        assertThat(g).isNotNull();
        assertThat(g.get("favourite").asBoolean()).isFalse();

        // someone else sees nothing of mine and can't fetch my picture
        assertThat(items(other)).isEmpty();
        mvc.perform(auth(get(BASE + "/{key}/image", key), other)).andExpect(status(404));

        // delete from the web → gone on the phone
        mvc.perform(auth(delete(BASE + "/{key}", "emoji_😂"), web)).andExpect(status(200));
        assertThat(items(phone).toString()).doesNotContain("emoji_😂");
    }

    @Test
    void idsAndPicturesAreChecked() throws Exception {
        Session me = signUp();
        // picture whose id isn't its hash
        mvc.perform(auth(put(BASE + "/{key}/image", "sha_" + "0".repeat(32)), me).param("mime", "image/webp").contentType(MediaType.APPLICATION_OCTET_STREAM).content(WEBP)).andExpect(status(400));
        // not a picture
        byte[] text = "hello world, not a picture".getBytes();
        mvc.perform(auth(put(BASE + "/{key}/image", StickerService.keyFor(text)), me).param("mime", "image/png").contentType(MediaType.APPLICATION_OCTET_STREAM).content(text)).andExpect(status(415));
        // emoji that doesn't match its id
        mvc.perform(auth(put(BASE + "/{key}", "emoji_😂"), me).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("kind", "EMOJI", "emoji", "🔥", "favourite", true)))).andExpect(status(400));
        // GIF links must be https
        mvc.perform(auth(put(BASE + "/{key}", "gif_x1"), me).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("kind", "GIF", "gif", Map.of("id", "x1", "previewUrl", "http://evil.example/x.gif"), "favourite", true)))).andExpect(status(400));
        assertThat(items(me)).isEmpty();
    }

    @org.springframework.beans.factory.annotation.Autowired StickerService stickers;

    @Test
    void deletingTheAccountRemovesItsStickers() throws Exception {
        Session me = signUp();
        mvc.perform(auth(put(BASE + "/{key}/image", StickerService.keyFor(WEBP)), me).param("mime", "image/webp").param("createdByMe", "true")
                .contentType(MediaType.APPLICATION_OCTET_STREAM).content(WEBP)).andExpect(status(200));
        assertThat(items(me)).hasSize(1);
        assertThat(stickers.domain()).isEqualTo("stickers");
        stickers.eraseUserData(me.userId());
        assertThat(items(me)).isEmpty();
    }
}
