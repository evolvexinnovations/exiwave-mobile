package com.exiwave.official;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.messaging.MessagingService;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.List;
import java.util.UUID;

/**
 * Delivers an official-account announcement (AppAdminService.postAnnouncement) as a real direct chat
 * message to every active user's chat list, not just the Channel post + Status update - closing the
 * "chat as well" part of the original 8 Dec request (see the comment above postAnnouncement). Runs on
 * the background pool, after the admin action's own transaction commits (same pattern as
 * NotificationService.onPushRequested): a rare, low-frequency admin action that pages through every
 * active user, so it must never contend with the request thread or hold up the admin's HTTP response.
 *
 * Each announcement is one MessageEnvelope per recipient (MessagingService.ANNOUNCEMENT_CONTENT_TYPE,
 * server-authored plaintext JSON {text, sentAt} in the envelope's own ciphertext field - same pattern
 * already used for receipts/timer/chatprivacy system envelopes). The mobile client recognizes that
 * content type and renders it as an ordinary incoming text bubble from "ExiWave" (see messageStore.ts).
 *
 * Deliberately NOT routed through the Kafka pipeline (messaging.kafka): Kafka there is still
 * basic/unproven (10 Dec R&D) and this is a rare admin action, not the high-volume path it was built
 * for. If that changes later, this is the one place to redirect.
 */
@Component
public class AnnouncementChatFanOut {
    private static final Logger log = LoggerFactory.getLogger(AnnouncementChatFanOut.class);
    private static final int BATCH_SIZE = 500;

    private final JdbcTemplate jdbc;
    private final MessagingService messaging;
    private final MeterRegistry metrics;

    public AnnouncementChatFanOut(JdbcTemplate jdbc, MessagingService messaging, MeterRegistry metrics) {
        this.jdbc = jdbc;
        this.messaging = messaging;
        this.metrics = metrics;
    }

    // Same pool/propagation reasoning as NotificationService.onPushRequested: on the background pool, a
    // REQUIRES_NEW transaction here takes its own DB connection instead of contending with the request thread.
    @Async("backgroundExecutor")
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onAnnouncementPosted(DomainEvents.AnnouncementPosted e) {
        UUID afterId = null;
        int sent = 0, failed = 0;
        while (true) {
            List<UUID> page = afterId == null
                    ? jdbc.queryForList(
                        "select id from app_user where state = 'ACTIVE' and id <> ? order by id limit ?",
                        UUID.class, OfficialAccount.USER_ID, BATCH_SIZE)
                    : jdbc.queryForList(
                        "select id from app_user where state = 'ACTIVE' and id <> ? and id > ? order by id limit ?",
                        UUID.class, OfficialAccount.USER_ID, afterId, BATCH_SIZE);
            if (page.isEmpty()) break;
            for (UUID userId : page) {
                try {
                    messaging.sendOfficialAnnouncement(e.announcementId(), userId, e.text(), e.postedAt(), e.mediaUrl(), e.mediaType());
                    sent++;
                } catch (Exception ex) {
                    failed++;
                    log.warn("Failed to deliver announcement chat message to user {}: {}", userId, ex.toString());
                }
            }
            afterId = page.get(page.size() - 1);
            if (page.size() < BATCH_SIZE) break;
        }
        metrics.counter("exiwave.announcement.chat_sent").increment(sent);
        if (failed > 0) metrics.counter("exiwave.announcement.chat_failed").increment(failed);
        // 11 Dec: the console's delivery numbers (real counts, not estimates).
        try { jdbc.update("update official_announcement set chat_sent = ?, chat_failed = ? where id = ?", sent, failed, e.announcementId()); }
        catch (RuntimeException ex) { log.warn("Couldn't record announcement delivery counts: {}", ex.toString()); }
        log.info("Official announcement delivered as chat message to {} users ({} failed)", sent, failed);
    }

    /** AppAdminService.deleteAnnouncement: retract the chat message too (channel post + status were already
     * pulled back synchronously) - same paging/population as the original send, so every device that got the
     * announcement also gets the retraction. */
    @Async("backgroundExecutor")
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onAnnouncementRetracted(DomainEvents.AnnouncementRetracted e) {
        UUID afterId = null;
        int sent = 0, failed = 0;
        while (true) {
            List<UUID> page = afterId == null
                    ? jdbc.queryForList(
                        "select id from app_user where state = 'ACTIVE' and id <> ? order by id limit ?",
                        UUID.class, OfficialAccount.USER_ID, BATCH_SIZE)
                    : jdbc.queryForList(
                        "select id from app_user where state = 'ACTIVE' and id <> ? and id > ? order by id limit ?",
                        UUID.class, OfficialAccount.USER_ID, afterId, BATCH_SIZE);
            if (page.isEmpty()) break;
            for (UUID userId : page) {
                try {
                    messaging.sendOfficialRetraction(e.announcementId(), e.postedAt(), userId);
                    sent++;
                } catch (Exception ex) {
                    failed++;
                    log.warn("Failed to retract announcement chat message for user {}: {}", userId, ex.toString());
                }
            }
            afterId = page.get(page.size() - 1);
            if (page.size() < BATCH_SIZE) break;
        }
        metrics.counter("exiwave.announcement.chat_retracted").increment(sent);
        if (failed > 0) metrics.counter("exiwave.announcement.chat_retract_failed").increment(failed);
        log.info("Official announcement retraction delivered to {} users ({} failed)", sent, failed);
    }
}
