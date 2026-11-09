package com.exiwave.connect.ops;

import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.connect.domain.ConnectRepositories;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;

/**
 * Connect retention + account deletion.
 * <ul>
 *   <li>Expires stale invitations; deletes connector call diagnostics after 90 days.</li>
 *   <li>On account deletion: removes memberships, platform role and the user's in-app inbox, and detaches
 *       the user from service applications (the application itself is the organization's record).</li>
 * </ul>
 */
@Component
public class ConnectHousekeeping implements AccountDataEraser {
    private static final Logger log = LoggerFactory.getLogger(ConnectHousekeeping.class);
    private final ConnectRepositories.Invitations invitations;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public ConnectHousekeeping(ConnectRepositories.Invitations invitations, JdbcTemplate jdbc, Clock clock) {
        this.invitations = invitations;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT3M")
    @Transactional
    public void sweep() {
        try {
            int expired = invitations.expireOlderThan(clock.instant());
            int calls = jdbc.update("delete from connector_call where created_at < ?", Timestamp.from(clock.instant().minus(Duration.ofDays(90))));
            if (expired + calls > 0) log.info("connect housekeeping invitationsExpired={} connectorCallsDeleted={}", expired, calls);
        } catch (RuntimeException e) {
            log.warn("connect housekeeping failed: {}", e.getClass().getSimpleName());
        }
    }

    @Override
    public String domain() { return "connect"; }

    @Override
    public void eraseUserData(UUID userId) {
        jdbc.update("delete from org_member where user_id = ?", userId);
        jdbc.update("delete from platform_admin where user_id = ?", userId);
        jdbc.update("delete from connect_notification where recipient_user_id = ?", userId);
        // what the person wrote or sent to businesses (kept for the business team) goes with their account
        jdbc.update("delete from connect_chat_photo where conversation_id in (select id from connect_conversation where customer_user_id = ?)", userId);
        jdbc.update("delete from connect_conversation_message where conversation_id in (select id from connect_conversation where customer_user_id = ?)", userId);
        jdbc.update("update service_request set applicant_id = null where applicant_id = ?", userId);
        jdbc.update("update org_invitation set status = 'REVOKED' where status = 'PENDING' and phone_hash = (select phone_hash from app_user where id = ?)", userId);
    }
}
