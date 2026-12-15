package com.exiwave.assistant;

import com.exiwave.messaging.MessagingService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/**
 * 13 Dec (owner): admins of a group with 50+ members get Exi free for a while. Every hour this starts the free
 * period for every admin who qualifies (people who open Exi first get it straight away - see ExiAccess.decide) and
 * tells each new one in the ExiWave chat. Each person is told once (markAnnounced is atomic across instances).
 */
@Component
public class ExiGroupRewardJob {
    private static final Logger log = LoggerFactory.getLogger(ExiGroupRewardJob.class);
    private final ExiAccess exi;
    private final MessagingService messaging;
    private final Clock clock;
    private final int imagesPerDay;
    private final boolean enabled;

    public ExiGroupRewardJob(ExiAccess exi, MessagingService messaging, Clock clock,
                             @Value("${exiwave.assistant.images.limit-per-user:10}") int imagesPerDay,
                             @Value("${exiwave.assistant.group-reward-job-enabled:true}") boolean enabled) {
        this.enabled = enabled;
        this.exi = exi;
        this.messaging = messaging;
        this.clock = clock;
        this.imagesPerDay = imagesPerDay;
    }

    @Scheduled(fixedDelayString = "${exiwave.assistant.group-reward-interval:PT1H}", initialDelayString = "PT3M")
    public void scheduled() { if (enabled) run(); }

    public void run() {
        try {
            int started = exi.awardAllEligible();
            int told = announce();
            if (started > 0 || told > 0) log.info("Exi group-admin reward: {} started, {} told", started, told);
        } catch (RuntimeException e) {
            log.warn("Exi group-admin reward job failed: {}", e.toString());
        }
    }

    /** Sends the ExiWave chat message to everyone whose free period started and who hasn't been told. */
    public int announce() {
        ExiAccess.GroupReward g = exi.groupReward();
        int told = 0;
        for (Map<String, Object> r : exi.rewardsToAnnounce(500)) {
            UUID user = (UUID) r.get("user_id");
            if (!exi.markAnnounced(user)) continue;
            Instant ends = ((java.sql.Timestamp) r.get("ends_at")).toInstant();
            try {
                messaging.sendOfficialAnnouncement(UUID.randomUUID(), user, text(g, (String) r.get("group_name"), ends), clock.instant(), null, null);
                told++;
            } catch (RuntimeException e) {
                log.warn("Couldn't tell {} about the Exi reward: {}", user, e.toString());
            }
        }
        return told;
    }

    public String text(ExiAccess.GroupReward g, String groupName, Instant ends) {
        long days = Math.max(1, (Duration.between(clock.instant(), ends).toHours() + 23) / 24);
        String group = groupName == null || groupName.isBlank() ? "Your group" : "Your group \"" + groupName.strip() + "\"";
        return "🎉 " + group + " has " + g.minMembers() + "+ members! As its admin you get Exi Assistant free for " + days
                + (days == 1 ? " day" : " days") + ": " + g.dailyLimit() + " messages and " + imagesPerDay
                + " pictures a day. Open Exi from the Home screen to try it.";
    }
}
