package com.exiwave.connect.conversation;

import com.exiwave.privacy.ReplyWindow;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.Map;
import java.util.UUID;

/**
 * A business account may write to a person who wrote to it within the last 24 hours, who linked their account there for
 * alerts, or who opted in to its updates ("ALLOW UPDATES") and hasn't stopped them (see {@link ReplyWindow}).
 */
@Component
public class BusinessReplyWindow implements ReplyWindow {
    private final NamedParameterJdbcTemplate jdbc;
    private final Clock clock;

    public BusinessReplyWindow(NamedParameterJdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Override
    public boolean isOpen(UUID senderId, UUID recipientId) {
        // Wrote to the business in the last 24 hours, or linked their account there for alerts (an explicit opt-in).
        Boolean open = jdbc.queryForObject("select exists (select 1 from business_account b join business_customer c on c.business_account_id = b.id "
                        + "where b.user_id = :sender and c.customer_user_id = :recipient and (c.last_inbound_at > :since "
                        + "or (c.updates_opted_in_at is not null and (c.updates_opted_out_at is null or c.updates_opted_out_at < c.updates_opted_in_at)))) "
                        + "or exists (select 1 from business_account b join customer_link l on l.business_account_id = b.id "
                        + "where b.user_id = :sender and l.user_id = :recipient and l.status = 'ACTIVE')",
                Map.of("sender", senderId, "recipient", recipientId, "since", Timestamp.from(clock.instant().minus(BusinessChatRuntime.REPLY_WINDOW))), Boolean.class);
        return Boolean.TRUE.equals(open);
    }
}
