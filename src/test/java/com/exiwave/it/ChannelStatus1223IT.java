package com.exiwave.it;

import com.exiwave.channels.ChannelStatusService;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** 23 Dec (tester rows 24–43): channel banner, media / links, channel Status (post, views, viewers, delete, expiry). */
class ChannelStatus1223IT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ChannelStatusService statuses;

    @Test
    void channelStatus_endToEnd() throws Exception {
        Session owner = signUp(), fan = signUp(), other = signUp();
        patchJson("/api/v1/users/me", fan, Map.of("displayName", "Rahul Kumar")).andExpect(status(200));
        String id = data(postJson("/api/v1/channels", owner, Map.of("name", "Status " + UUID.randomUUID(), "category", "TECH")).andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/channels/" + id + "/follow", fan).andExpect(status(200));

        // photo status: upload as a status transfer, then post it to the channel
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4};
        String tid = data(postJson("/api/v1/transfers", owner, Map.of("purpose", "status", "fileName", "s.png", "contentType", "image/png", "size", png.length)).andExpect(status(200)).andReturn()).get("id").asText();
        mvc.perform(auth(put("/api/v1/transfers/" + tid + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(png), owner)).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/status", fan, Map.of("kind", "text", "text", "hi")).andExpect(status(403));
        postJson("/api/v1/channels/" + id + "/status", owner, Map.of("kind", "image", "mediaTransferId", tid, "mimeType", "image/png", "hours", 5)).andExpect(status(400));
        JsonNode photo = data(postJson("/api/v1/channels/" + id + "/status", owner, Map.of("kind", "image", "mediaTransferId", tid, "mimeType", "image/png")).andExpect(status(200)).andReturn());
        String sid = photo.get("id").asText();
        JsonNode text = data(postJson("/api/v1/channels/" + id + "/status", owner, Map.of("kind", "text", "text", "New feature live!", "bg", "#7C3AED", "hours", 48)).andExpect(status(200)).andReturn());

        // followers see both (newest first) and can fetch the photo; no view counts for them
        JsonNode list = data(getAs("/api/v1/channels/" + id + "/status", fan).andExpect(status(200)).andReturn());
        assertThat(list).hasSize(2);
        assertThat(list.get(0).get("id").asText()).isEqualTo(text.get("id").asText());
        assertThat(list.get(0).path("viewCount").isMissingNode() || list.get(0).get("viewCount").isNull()).isTrue();
        byte[] back = mvc.perform(auth(get("/api/v1/transfers/" + tid + "/content"), other)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(back).isEqualTo(png);

        // the follower's Status tab: one channel, 2 unseen → view one → 1 unseen
        JsonNode feed = data(getAs("/api/v1/channels/status-feed", fan).andExpect(status(200)).andReturn());
        assertThat(feed).hasSize(1);
        assertThat(feed.get(0).get("unseen").asInt()).isEqualTo(2);
        postJson("/api/v1/channels/" + id + "/status/" + sid + "/view", fan).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/status/" + sid + "/view", fan).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/status/" + sid + "/view", owner).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/status-feed", fan).andReturn()).get(0).get("unseen").asInt()).isEqualTo(1);
        assertThat(data(getAs("/api/v1/channels/status-feed", other).andReturn())).isEmpty();

        // admins: view counts + who viewed (names only); others can't
        JsonNode mine = data(getAs("/api/v1/channels/" + id + "/status", owner).andReturn());
        assertThat(mine.get(1).get("viewCount").asLong()).isEqualTo(1);
        JsonNode viewers = data(getAs("/api/v1/channels/" + id + "/status/" + sid + "/viewers", owner).andExpect(status(200)).andReturn());
        assertThat(viewers.get("total").asLong()).isEqualTo(1);
        assertThat(viewers.get("viewers").get(0).get("displayName").asText()).isEqualTo("Rahul Kumar");
        assertThat(viewers.toString()).doesNotContain("phone");
        getAs("/api/v1/channels/" + id + "/status/" + sid + "/viewers", fan).andExpect(status(403));

        // delete: gone, and its photo can't be fetched any more
        deleteAs("/api/v1/channels/" + id + "/status/" + sid, fan).andExpect(status(403));
        deleteAs("/api/v1/channels/" + id + "/status/" + sid, owner).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/" + id + "/status", fan).andReturn())).hasSize(1);
        mvc.perform(auth(get("/api/v1/transfers/" + tid + "/content"), other)).andExpect(status(404));

        // expiry: past its time it leaves the list and the feed
        jdbc.update("update channel_status set expires_at = now() - interval '1 minute' where id = ?", UUID.fromString(text.get("id").asText()));
        assertThat(data(getAs("/api/v1/channels/" + id + "/status", fan).andReturn())).isEmpty();
        assertThat(data(getAs("/api/v1/channels/status-feed", fan).andReturn())).isEmpty();
        assertThat(statuses.expire()).isGreaterThanOrEqualTo(1);
    }

    @Test
    void bannerAndSharedMediaLinks() throws Exception {
        Session owner = signUp(), fan = signUp();
        String id = data(postJson("/api/v1/channels", owner, Map.of("name", "Banner " + UUID.randomUUID())).andExpect(status(200)).andReturn()).get("id").asText();
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
        mvc.perform(auth(put("/api/v1/channels/" + id + "/banner").contentType(MediaType.IMAGE_PNG).content(png), fan)).andExpect(status(403));
        mvc.perform(auth(put("/api/v1/channels/" + id + "/banner").contentType(MediaType.IMAGE_PNG).content(png), owner)).andExpect(status(200));
        getAs("/api/v1/channels/" + id + "/banner", fan).andExpect(status(200));
        assertThat(data(getAs("/api/v1/channels/" + id, fan).andReturn()).path("bannerUpdatedAt").asText("")).isNotBlank();

        postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "Read https://example.com/a and more", "linkUrl", "https://example.com/b")).andExpect(status(200));
        String pid = data(postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "photo")).andExpect(status(200)).andReturn()).get("id").asText();
        mvc.perform(auth(put("/api/v1/channels/" + id + "/posts/" + pid + "/image").contentType(MediaType.IMAGE_PNG).content(png), owner)).andExpect(status(200));
        JsonNode shared = data(getAs("/api/v1/channels/" + id + "/shared", fan).andExpect(status(200)).andReturn());
        assertThat(shared.get("media")).hasSize(1);
        assertThat(shared.get("links").toString()).contains("https://example.com/a").contains("https://example.com/b");
    }
}
