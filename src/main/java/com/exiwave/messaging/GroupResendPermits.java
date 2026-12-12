package com.exiwave.messaging;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.UUID;

/**
 * 12 Dec (owner: "whether it is older version or new version messages should be visible - in few mobiles it is visible
 * in few it is not"). A group message a member's phone couldn't read is recovered person to person: the member's phone
 * sends the original sender a "resend" request, and the sender's phone answers with a direct copy. Both are DIRECT
 * messages, so one-to-one privacy (Time rules, "who can message me", unknown contacts) refused them between group
 * members who aren't allowed contacts - the message stayed "Waiting for this message (E1)" for good.
 *
 * A resend request between members of the same group is now always accepted, and it lets the person asked answer the
 * requester with a few direct copies for a short while (one per request, at most {@value #MAX}, {@link #TTL}). The
 * answering phone needs no update: old apps answer with an ordinary direct message, which this permit lets through.
 * Kept in Redis (shared by every instance, expires on its own); without Redis no permit is given (behaviour as before).
 */
@Component
public class GroupResendPermits {
    private static final Logger log = LoggerFactory.getLogger(GroupResendPermits.class);
    static final Duration TTL = Duration.ofMinutes(30);
    static final int MAX = 100;

    private final StringRedisTemplate redis;

    public GroupResendPermits(StringRedisTemplate redis) { this.redis = redis; }

    private static String key(UUID answerer, UUID requester) { return "gresend:" + answerer + ":" + requester; }

    /** {@code requester} asked {@code answerer} to re-send a group message: one more direct copy may come back. */
    public void grant(UUID answerer, UUID requester) {
        try {
            String k = key(answerer, requester);
            Long n = redis.opsForValue().increment(k);
            if (n != null && n > MAX) redis.opsForValue().set(k, String.valueOf(MAX), TTL);
            else redis.expire(k, TTL);
        } catch (RuntimeException e) { log.warn("resend permit not stored: {}", e.toString()); }
    }

    /** Uses one permit for a direct copy from {@code answerer} to {@code requester}; false when there is none. */
    public boolean consume(UUID answerer, UUID requester) {
        try {
            String k = key(answerer, requester);
            Long left = redis.opsForValue().decrement(k);
            if (left == null) return false;
            if (left < 0) { redis.delete(k); return false; }
            return true;
        } catch (RuntimeException e) { log.warn("resend permit not read: {}", e.toString()); return false; }
    }
}
