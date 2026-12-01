package com.exiwave.connect.conversation;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.connect.ConnectProperties;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectEnums.MemberStatus;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Conversation;
import com.exiwave.connect.domain.OrgMember;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * "Customer waiting" on the team's phones the moment a business chat is handed to a person, and once more after
 * {@link #REMIND_AFTER} if nobody has replied. Goes to every active member who can handle tasks (owner, admins, operators,
 * support agents). The push never contains what the customer wrote — only the business name and a link to the chat.
 */
@Component
public class HandoffAlerts {
    public static final Duration REMIND_AFTER = Duration.ofMinutes(15);
    public static final String TYPE = "business.handoff";
    private static final Logger log = LoggerFactory.getLogger(HandoffAlerts.class);

    private final ConnectRepositories.Members members;
    private final ConnectRepositories.Conversations conversations;
    private final ConnectRepositories.BusinessAccounts businesses;
    private final ApplicationEventPublisher events;
    private final ConnectProperties props;
    private final TransactionTemplate tx;
    private final MeterRegistry metrics;
    private final Clock clock;
    private final String consoleUrl;

    public HandoffAlerts(ConnectRepositories.Members members, ConnectRepositories.Conversations conversations, ConnectRepositories.BusinessAccounts businesses,
                         ApplicationEventPublisher events, ConnectProperties props, TransactionTemplate tx, MeterRegistry metrics, Clock clock,
                         @Value("${exiwave.connect.console-url:https://www.exiwave.org/console/}") String consoleUrl) {
        this.members = members; this.conversations = conversations; this.businesses = businesses; this.events = events; this.props = props;
        this.tx = tx; this.metrics = metrics; this.clock = clock; this.consoleUrl = consoleUrl.endsWith("/") ? consoleUrl : consoleUrl + "/";
    }

    /** Who hears about waiting customers: active members whose role can work on tasks. */
    List<UUID> team(UUID orgId) {
        return members.findByOrgIdAndStatusOrderByCreatedAt(orgId, MemberStatus.ACTIVE, PageRequest.of(0, 200)).stream()
                .filter(m -> Permission.of(m.getRole()).contains(Permission.TASK_MANAGE)).map(OrgMember::getUserId).toList();
    }

    /** The chat was just handed over (called after the handover is saved). */
    public void handedOver(BusinessAccount b, Conversation c) {
        push(b, c, false);
        events.publishEvent(new com.exiwave.connect.inbox.InboxService.InboxChanged(c.getOrgId(), c.getId(), "handoff"));   // SLA clocks + live inbox
    }

    /** The customer wrote again in a chat the team is handling: open inboxes refresh it live. */
    public void customerWrote(Conversation c) {
        events.publishEvent(new com.exiwave.connect.inbox.InboxService.InboxChanged(c.getOrgId(), c.getId(), "message"));
    }

    /** One reminder per handover when nobody has replied after {@link #REMIND_AFTER}. */
    @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT50S")
    public void remind() {
        if (!props.engine().enabled()) return;
        try {
            Instant now = clock.instant();
            List<Conversation> due = conversations.findUnansweredHandoffs(now.minus(REMIND_AFTER), PageRequest.of(0, 200));
            for (Conversation c : due) {
                Boolean claimed = tx.execute(s -> conversations.findById(c.getId())
                        .filter(x -> x.getHandoffRemindedAt() == null)
                        .map(x -> { x.setHandoffRemindedAt(now); conversations.saveAndFlush(x); return true; }).orElse(false));
                if (Boolean.TRUE.equals(claimed)) businesses.findById(c.getBusinessAccountId()).ifPresent(b -> push(b, c, true));
            }
        } catch (RuntimeException e) {
            log.warn("handoff reminders failed: {}", e.toString());
        }
    }

    private void push(BusinessAccount b, Conversation c, boolean reminder) {
        Map<String, String> data = new LinkedHashMap<>();
        data.put("businessName", b.getDisplayName());
        data.put("orgId", c.getOrgId().toString());
        data.put("conversationId", c.getId().toString());
        data.put("reminder", String.valueOf(reminder));
        data.put("url", consoleUrl + "#/connect/" + c.getOrgId() + "/conversations/" + c.getId());
        for (UUID user : team(c.getOrgId())) {
            events.publishEvent(new DomainEvents.PushRequested(user, null, TYPE, "handoff:" + c.getId() + (reminder ? ":r" : ""), data, true, false));
        }
        metrics.counter("exiwave.connect.chat.handoff_alerts", "reminder", String.valueOf(reminder)).increment();
    }
}
