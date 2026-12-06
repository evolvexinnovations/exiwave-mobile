package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 6 Dec (owner list: "scheduling a status"): a status with publishAt goes up then. Until it starts only the author
 * sees it (in "mine"); nobody can view, like or reshare it; its 24 h count from the start; at most 7 days ahead.
 */
class StatusScheduledIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired com.exiwave.status.StatusVisibility visibility;
    @Autowired com.exiwave.status.StatusService statuses;
    private static final String CT = Base64.getEncoder().encodeToString("sealed".getBytes());

    private boolean inFeed(Session s, String id) throws Exception {
        for (JsonNode n : data(getAs("/api/v1/status/feed?limit=50", s).andExpect(status(200)).andReturn())) if (n.get("id").asText().equals(id)) return true;
        return false;
    }

    @Test
    void hiddenUntilItsTimeThenLive() throws Exception {
        Session author = signUp(), friend = signUp();
        postJson("/api/v1/contacts", author, Map.of("userId", friend.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", friend, Map.of("userId", author.userId())).andExpect(status(200));
        Instant at = Instant.now().plus(2, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS);
        JsonNode own = data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS", "publishAt", at.toString()))
                .andExpect(status(200)).andReturn());
        String id = own.get("id").asText();
        assertThat(Instant.parse(own.get("createdAt").asText())).isEqualTo(at);
        assertThat(Instant.parse(own.get("expiresAt").asText())).isEqualTo(at.plus(24, ChronoUnit.HOURS));

        // The author sees it (to show "Scheduled for …"); the friend doesn't, and can't open, like or reshare it.
        boolean inMine = false;
        for (JsonNode n : data(getAs("/api/v1/status/mine", author).andExpect(status(200)).andReturn())) inMine |= n.get("id").asText().equals(id);
        assertThat(inMine).isTrue();
        assertThat(inFeed(friend, id)).isFalse();
        getAs("/api/v1/status/" + id, friend).andExpect(status(404));
        postJson("/api/v1/status/" + id + "/like", friend).andExpect(status(404));

        // Its time comes → live for the friend.
        jdbc.update("update status_post set created_at = now() - interval '1 minute', expires_at = now() + interval '1 day' where id = ?", UUID.fromString(id));
        assertThat(inFeed(friend, id)).isTrue();
        getAs("/api/v1/status/" + id, friend).andExpect(status(200));
    }

    @Test
    void atMostSevenDaysAheadAndAuthorCanCancel() throws Exception {
        Session author = signUp();
        postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS", "publishAt", Instant.now().plus(8, ChronoUnit.DAYS).toString()))
                .andExpect(status(400));
        // A time in the past (or now) just posts now.
        JsonNode now = data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS", "publishAt", Instant.now().minusSeconds(600).toString()))
                .andExpect(status(200)).andReturn());
        assertThat(Instant.parse(now.get("createdAt").asText())).isAfter(Instant.now().minusSeconds(60));
        String id = data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS", "publishAt", Instant.now().plus(1, ChronoUnit.DAYS).toString()))
                .andExpect(status(200)).andReturn()).get("id").asText();
        deleteAs("/api/v1/status/" + id, author).andExpect(status(200));
    }

    @Test
    void onlyTheAuthorMayFetchScheduledMediaEarly() throws Exception {
        Session author = signUp(), friend = signUp();
        postJson("/api/v1/contacts", author, Map.of("userId", friend.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", friend, Map.of("userId", author.userId())).andExpect(status(200));
        UUID id = UUID.fromString(data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS",
                "publishAt", Instant.now().plus(3, ChronoUnit.HOURS).toString())).andExpect(status(200)).andReturn()).get("id").asText());
        assertThat(visibility.canViewStatus(id, author.userId())).isTrue();
        assertThat(visibility.canViewStatus(id, friend.userId())).isFalse();
        // deleted → nobody, not even the author
        deleteAs("/api/v1/status/" + id, author).andExpect(status(200));
        assertThat(visibility.canViewStatus(id, author.userId())).isFalse();
    }

    private boolean livePushFor(UUID author, String id) {
        return PushCapture.SEEN.stream().anyMatch(e -> "status.live".equals(e.type()) && author.equals(e.userId()) && id.equals(e.data().get("statusId")));
    }
    private long newFramesFor(UUID viewer, String id) {
        return PushCapture.STATUS_FRAMES.stream().filter(f -> "status.new".equals(f.type()) && viewer.equals(f.userId()) && f.payload() instanceof Map<?, ?> m && id.equals(m.get("statusId"))).count();
    }

    @Test
    void goingLiveTellsTheAudienceAndTheAuthorOnce() throws Exception {
        Session author = signUp(), friend = signUp(), stranger = signUp();
        postJson("/api/v1/contacts", author, Map.of("userId", friend.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", friend, Map.of("userId", author.userId())).andExpect(status(200));
        String id = data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS",
                "publishAt", Instant.now().plus(2, ChronoUnit.HOURS).toString())).andExpect(status(200)).andReturn()).get("id").asText();
        UUID sid = UUID.fromString(id);
        // Posting it for later tells nobody yet, and the job leaves it alone before its time.
        statuses.announceDue();
        assertThat(newFramesFor(friend.userId(), id)).isZero();
        assertThat(livePushFor(author.userId(), id)).isFalse();
        assertThat(jdbc.queryForObject("select go_live_pending from status_post where id = ?", Boolean.class, sid)).isTrue();

        // Its time comes → announced (by this call or by the background job — exactly once either way).
        jdbc.update("update status_post set created_at = now() - interval '1 second', expires_at = now() + interval '1 day' where id = ?", sid);
        statuses.announceDue();
        long until = System.currentTimeMillis() + 5000;
        while (!livePushFor(author.userId(), id) && System.currentTimeMillis() < until) Thread.sleep(50);
        assertThat(livePushFor(author.userId(), id)).isTrue();
        assertThat(newFramesFor(friend.userId(), id)).isGreaterThan(0);
        assertThat(newFramesFor(stranger.userId(), id)).isZero();
        assertThat(jdbc.queryForObject("select go_live_pending from status_post where id = ?", Boolean.class, sid)).isFalse();
        long frames = newFramesFor(friend.userId(), id);
        statuses.announceDue();
        assertThat(newFramesFor(friend.userId(), id)).isEqualTo(frames);
        assertThat(PushCapture.SEEN.stream().filter(e -> "status.live".equals(e.type()) && id.equals(e.data().get("statusId"))).count()).isEqualTo(1);
    }

    @Test
    void deletedBeforeItsTimeIsNeverAnnounced() throws Exception {
        Session author = signUp(), friend = signUp();
        postJson("/api/v1/contacts", author, Map.of("userId", friend.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", friend, Map.of("userId", author.userId())).andExpect(status(200));
        String id = data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS",
                "publishAt", Instant.now().plus(2, ChronoUnit.HOURS).toString())).andExpect(status(200)).andReturn()).get("id").asText();
        deleteAs("/api/v1/status/" + id, author).andExpect(status(200));
        jdbc.update("update status_post set created_at = now() - interval '1 second' where id = ?", UUID.fromString(id));
        statuses.announceDue();
        Thread.sleep(300);
        assertThat(livePushFor(author.userId(), id)).isFalse();
        assertThat(newFramesFor(friend.userId(), id)).isZero();
    }

    @Test
    void aStatusPostedNowIsNotPendingAndGetsNoLivePush() throws Exception {
        Session author = signUp();
        String id = data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS"))
                .andExpect(status(200)).andReturn()).get("id").asText();
        assertThat(jdbc.queryForObject("select go_live_pending from status_post where id = ?", Boolean.class, UUID.fromString(id))).isFalse();
        statuses.announceDue();
        assertThat(livePushFor(author.userId(), id)).isFalse();
    }

    @Test
    void severalServersAtOnceStillAnnounceEachOnlyOnce() throws Exception {
        Session author = signUp();
        java.util.List<String> ids = new java.util.ArrayList<>();
        for (int i = 0; i < 12; i++) ids.add(data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", CT, "audience", "CONTACTS",
                "publishAt", Instant.now().plus(2, ChronoUnit.HOURS).toString())).andExpect(status(200)).andReturn()).get("id").asText());
        for (String id : ids) jdbc.update("update status_post set created_at = now() - interval '1 second' where id = ?", UUID.fromString(id));
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(4);
        java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
        java.util.List<java.util.concurrent.Future<Integer>> runs = new java.util.ArrayList<>();
        for (int t = 0; t < 4; t++) runs.add(pool.submit(() -> { go.await(); return statuses.announceDue(); }));
        go.countDown();
        for (var r : runs) r.get();
        pool.shutdown();
        Thread.sleep(300);
        for (String id : ids)
            assertThat(PushCapture.SEEN.stream().filter(e -> "status.live".equals(e.type()) && id.equals(e.data().get("statusId"))).count()).as(id).isEqualTo(1);
    }
}
