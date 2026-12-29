package com.exiwave.common.ratelimit;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Fixed-window counters in Redis (shared across ECS tasks). If Redis is unreachable, falls back to
 * a bounded per-instance window so limits still apply (looser, never absent). Keys are hashed
 * identifiers (never raw phone numbers).
 */
@Component
public class RateLimiter {
    private static final Logger log = LoggerFactory.getLogger(RateLimiter.class);
    private static final int LOCAL_MAX_KEYS = 50_000;

    private final StringRedisTemplate redis;
    private final boolean enabled;
    private final Clock clock;
    private final Counter denied;
    private final Counter redisFailures;
    private final Map<String, LocalWindow> local = new ConcurrentHashMap<>();

    public RateLimiter(StringRedisTemplate redis, ExiWaveProperties props, Clock clock, MeterRegistry metrics) {
        this.redis = redis;
        this.enabled = props.rateLimit().enabled();
        this.clock = clock;
        this.denied = metrics.counter("exiwave.ratelimit.denied");
        this.redisFailures = metrics.counter("exiwave.ratelimit.redis_failures");
    }

    /** Throws RATE_LIMITED when {@code key} has exceeded {@code limit} within {@code window}. */
    public void check(String key, int limit, Duration window) {
        if (!enabled) return;
        if (!tryAcquire(key, limit, window)) {
            denied.increment();
            throw ApiException.rateLimited();
        }
    }

    public boolean tryAcquire(String key, int limit, Duration window) {
        if (!enabled) return true;
        String redisKey = "rl:" + key;
        try {
            Long count = redis.opsForValue().increment(redisKey);
            if (count != null && count == 1L) redis.expire(redisKey, window);
            return count == null || count <= limit;
        } catch (RuntimeException e) {
            redisFailures.increment();
            log.warn("rate-limit redis unavailable, using local window: {}", e.getClass().getSimpleName());
            return localAcquire(key, limit, window);
        }
    }

    /**
     * 28 Dec: forget {@code key}'s count now (used as a short lock: tryAcquire(key, 1, ttl) … release(key)), so the
     * next tryAcquire succeeds at once. The window's TTL still clears it if this is never called (e.g. a crash).
     */
    public void release(String key) {
        if (!enabled) return;
        local.remove(key);
        try { redis.delete("rl:" + key); }
        catch (RuntimeException e) { redisFailures.increment(); }
    }

    private boolean localAcquire(String key, int limit, Duration window) {
        long now = clock.millis();
        if (local.size() > LOCAL_MAX_KEYS) local.entrySet().removeIf(e -> e.getValue().resetAt.get() < now);
        LocalWindow w = local.computeIfAbsent(key, k -> new LocalWindow(now + window.toMillis()));
        if (w.resetAt.get() < now) {
            w.resetAt.set(now + window.toMillis());
            w.count.set(0);
        }
        return w.count.incrementAndGet() <= limit;
    }

    private static final class LocalWindow {
        final AtomicLong resetAt;
        final AtomicInteger count = new AtomicInteger();
        LocalWindow(long resetAt) { this.resetAt = new AtomicLong(resetAt); }
    }
}
