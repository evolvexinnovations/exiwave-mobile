package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Status likes: a contact who can see a status can like it (idempotent, also counts as a view) and take the like back;
 * the author can't like their own; someone outside the audience gets 404. The author's /status/mine shows the like
 * count and, per viewer, whether they liked it; the liker's feed shows liked=true. A new like queues one push.
 */
class StatusLikesIT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;

    private static final String CT = "eyJ0ZXh0IjoiaGkifQ==";

    private UUID post(Session author) throws Exception {
        return UUID.fromString(data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS"))
                .andExpect(status(200)).andReturn()).get("id").asText());
    }

    private List<PushOutbox> likePushes(Session to, UUID statusId) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5_000;
        List<PushOutbox> found = List.of();
        while (System.currentTimeMillis() < deadline) {
            found = outbox.findAll().stream().filter(o -> o.getUserId().equals(to.userId()) && o.getDedupeKey().startsWith("slike:" + statusId)).toList();
            if (!found.isEmpty()) return found;
            Thread.sleep(100);
        }
        return found;
    }

    @Test
    void likeUnlikeAndAuthorView() throws Exception {
        Session author = signUp(), friend = signUp(), stranger = signUp();
        postJson("/api/v1/contacts", author, Map.of("userId", friend.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", friend, Map.of("userId", author.userId())).andExpect(status(200));
        putJson("/api/v1/devices/me/push-token", author, Map.of("pushToken", "ExponentPushToken[sl-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
        UUID id = post(author);

        JsonNode liked = data(postJson("/api/v1/status/" + id + "/like", friend).andExpect(status(200)).andReturn());
        assertThat(liked.get("liked").asBoolean()).isTrue();
        assertThat(liked.get("likeCount").asInt()).isEqualTo(1);
        // idempotent
        JsonNode again = data(postJson("/api/v1/status/" + id + "/like", friend).andExpect(status(200)).andReturn());
        assertThat(again.get("likeCount").asInt()).isEqualTo(1);

        postJson("/api/v1/status/" + id + "/like", author).andExpect(status(400));
        postJson("/api/v1/status/" + id + "/like", stranger).andExpect(status(404));
        postJson("/api/v1/status/" + UUID.randomUUID() + "/like", friend).andExpect(status(404));

        JsonNode mine = data(getAs("/api/v1/status/mine", author).andExpect(status(200)).andReturn()).get(0);
        assertThat(mine.get("likeCount").asInt()).isEqualTo(1);
        assertThat(mine.get("viewCount").asInt()).isEqualTo(1);                       // the like recorded the view
        assertThat(mine.get("viewers").get(0).asText()).isEqualTo(friend.userId().toString());
        assertThat(mine.get("views").get(0).get("userId").asText()).isEqualTo(friend.userId().toString());
        assertThat(mine.get("views").get(0).get("liked").asBoolean()).isTrue();
        assertThat(mine.get("views").get(0).hasNonNull("viewedAt")).isTrue();

        JsonNode feed = data(getAs("/api/v1/status/feed", friend).andExpect(status(200)).andReturn());
        assertThat(feed.get(0).get("id").asText()).isEqualTo(id.toString());
        assertThat(feed.get(0).get("liked").asBoolean()).isTrue();

        List<PushOutbox> pushes = likePushes(author, id);
        assertThat(pushes).singleElement().satisfies(p -> {
            assertThat(p.getType()).isEqualTo("status.like");
            assertThat(p.getDedupeKey()).startsWith("slike:" + id + ":" + friend.userId());
        });

        JsonNode unliked = data(deleteAs("/api/v1/status/" + id + "/like", friend).andExpect(status(200)).andReturn());
        assertThat(unliked.get("liked").asBoolean()).isFalse();
        assertThat(unliked.get("likeCount").asInt()).isZero();
        deleteAs("/api/v1/status/" + id + "/like", friend).andExpect(status(200));   // idempotent
        assertThat(data(getAs("/api/v1/status/feed", friend).andReturn()).get(0).get("liked").asBoolean()).isFalse();
        JsonNode after = data(getAs("/api/v1/status/mine", author).andReturn()).get(0);
        assertThat(after.get("likeCount").asInt()).isZero();
        assertThat(after.get("views").get(0).get("liked").asBoolean()).isFalse();
    }

    /** 30 Dec (owner's mockup): an emoji reaction shows next to the viewer in "Viewed by"; changing it doesn't re-notify. */
    @Test
    void emojiReaction_showsInViewedBy_andInMyFeed() throws Exception {
        Session author = signUp(), friend = signUp();
        postJson("/api/v1/contacts", author, Map.of("userId", friend.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", friend, Map.of("userId", author.userId())).andExpect(status(200));
        putJson("/api/v1/devices/me/push-token", author, Map.of("pushToken", "ExponentPushToken[se-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
        UUID id = post(author);

        postJson("/api/v1/status/" + id + "/like", friend, Map.of("emoji", "hello")).andExpect(status(400));
        JsonNode r = data(postJson("/api/v1/status/" + id + "/like", friend, Map.of("emoji", "😍")).andExpect(status(200)).andReturn());
        assertThat(r.get("likeCount").asInt()).isEqualTo(1);
        JsonNode v = data(getAs("/api/v1/status/mine", author).andReturn()).get(0).get("views").get(0);
        assertThat(v.get("liked").asBoolean()).isTrue();
        assertThat(v.get("emoji").asText()).isEqualTo("😍");
        assertThat(data(getAs("/api/v1/status/feed", friend).andReturn()).get(0).get("reaction").asText()).isEqualTo("😍");

        data(postJson("/api/v1/status/" + id + "/like", friend, Map.of("emoji", "😂")).andExpect(status(200)).andReturn());
        assertThat(data(getAs("/api/v1/status/mine", author).andReturn()).get(0).get("views").get(0).get("emoji").asText()).isEqualTo("😂");
        postJson("/api/v1/status/" + id + "/like", friend).andExpect(status(200));      // the heart again: emoji cleared
        assertThat(data(getAs("/api/v1/status/mine", author).andReturn()).get(0).get("views").get(0).hasNonNull("emoji")).isFalse();
        assertThat(likePushes(author, id)).hasSize(1);
    }
}
