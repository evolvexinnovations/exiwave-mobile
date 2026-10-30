package com.exiwave.privacy;

import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.identity.UserService;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.*;

/**
 * The single entry point every path (REST, WebSocket, internal services, background workers) uses to
 * ask "may {@code sender} reach {@code recipient} over {@code channel} right now?". Fails closed:
 * any exception while loading inputs becomes a denial with RECIPIENT_UNAVAILABLE.
 */
@Service
public class CommunicationAuthorizationService {
    private final PolicyService policies;
    private final RelationshipQuery relationships;
    private final UserService users;
    private final Clock clock;
    private final Timer timer;
    private final MeterRegistry metrics;
    private final ObjectProvider<ReplyWindow> replyWindow;

    public CommunicationAuthorizationService(PolicyService policies, RelationshipQuery relationships, UserService users,
                                             Clock clock, MeterRegistry metrics, ObjectProvider<ReplyWindow> replyWindow) {
        this.replyWindow = replyWindow;
        this.policies = policies;
        this.relationships = relationships;
        this.users = users;
        this.clock = clock;
        this.metrics = metrics;
        this.timer = Timer.builder("exiwave.policy.evaluate").publishPercentileHistogram().register(metrics);
    }

    public Decision authorize(UUID senderId, UUID recipientId, Channel channel) {
        return timer.record(() -> {
            try {
                if (!users.existsActive(recipientId)) return Decision.deny(Decision.Reason.RECIPIENT_UNAVAILABLE, 0);
                PolicySnapshot snap = policies.snapshot(recipientId);
                PolicyEvaluator.Relationship rel = new PolicyEvaluator.Relationship(
                        relationships.isContact(recipientId, senderId),
                        relationships.isBlocked(recipientId, senderId),
                        relationships.isBlocked(senderId, recipientId));
                Decision d = PolicyEvaluator.evaluate(snap, senderId, rel, channel, clock.instant());
                if (!d.authorized() && channel == Channel.MESSAGE
                        && (d.reason() == Decision.Reason.NOT_A_CONTACT || d.reason() == Decision.Reason.UNKNOWN_REJECTED)) {
                    ReplyWindow w = replyWindow.getIfAvailable();
                    if (w != null && w.isOpen(senderId, recipientId)) {
                        d = PolicyEvaluator.evaluate(snap, senderId, new PolicyEvaluator.Relationship(true, rel.recipientBlockedSender(), rel.senderBlockedRecipient()),
                                channel, clock.instant());
                    }
                }
                metrics.counter("exiwave.policy.decision", "channel", channel.name(), "authorized", String.valueOf(d.authorized()),
                        "reason", d.reason().name()).increment();
                return d;
            } catch (RuntimeException e) {
                metrics.counter("exiwave.policy.decision", "channel", channel.name(), "authorized", "false", "reason", "ERROR").increment();
                return Decision.deny(Decision.Reason.RECIPIENT_UNAVAILABLE, 0);
            }
        });
    }

    /** Batch evaluation for group fan-out: one decision per recipient. */
    public Map<UUID, Decision> authorizeMany(UUID senderId, List<UUID> recipientIds, Channel channel) {
        Map<UUID, Decision> out = new LinkedHashMap<>();
        for (UUID r : recipientIds) out.put(r, authorize(senderId, r, channel));
        return out;
    }
}
