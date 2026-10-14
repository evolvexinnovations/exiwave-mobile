package com.exiwave.realtime;

import com.exiwave.common.config.ExiWaveProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;

/**
 * Ephemeral presence in Redis: which instance currently holds a device's WebSocket. Entries expire
 * unless refreshed by heartbeats, so a crashed task's connections disappear within {@code presenceTtl}.
 * Presence means "a socket is open", never "the person is looking at the screen".
 */
@Service
public class PresenceService {
    private static final Logger log = LoggerFactory.getLogger(PresenceService.class);
    private final StringRedisTemplate redis;
    private final String instanceId;
    private final Duration ttl;
    private final int maxConnections;

    public PresenceService(StringRedisTemplate redis, ExiWaveProperties props) {
        this.redis = redis;
        this.instanceId = props.realtime().instanceId();
        this.ttl = props.realtime().presenceTtl();
        this.maxConnections = props.realtime().maxConnectionsPerUser();
    }

    public String instanceId() {
        return instanceId;
    }

    /** Connection quota per account. If Redis is down, connections are allowed (quota is a soft limit). */
    public boolean tryReserveConnection(UUID userId) {
        try {
            Long n = redis.opsForValue().increment(connKey(userId));
            redis.expire(connKey(userId), ttl.multipliedBy(2));
            if (n != null && n > maxConnections) {
                redis.opsForValue().decrement(connKey(userId));
                return false;
            }
            return true;
        } catch (RuntimeException e) {
            return true;
        }
    }

    public void releaseConnection(UUID userId) {
        try {
            Long n = redis.opsForValue().decrement(connKey(userId));
            if (n != null && n <= 0) redis.delete(connKey(userId));
        } catch (RuntimeException ignored) {}
    }

    public void markOnline(UUID userId, UUID deviceId) {
        try {
            redis.opsForValue().set(deviceKey(deviceId), instanceId, ttl);
            redis.opsForSet().add(userKey(userId), deviceId.toString());
            redis.expire(userKey(userId), ttl);
        } catch (RuntimeException e) {
            log.warn("presence write failed: {}", e.getClass().getSimpleName());
        }
    }

    public void refresh(UUID userId, UUID deviceId) {
        markOnline(userId, deviceId);
    }

    public void markOffline(UUID userId, UUID deviceId) {
        try {
            redis.delete(deviceKey(deviceId));
            redis.opsForSet().remove(userKey(userId), deviceId.toString());
        } catch (RuntimeException ignored) {}
    }

    /** Instance id holding the device's socket, or null when offline/unknown. */
    public String instanceFor(UUID deviceId) {
        try {
            return redis.opsForValue().get(deviceKey(deviceId));
        } catch (RuntimeException e) {
            return null;
        }
    }

    public boolean isDeviceOnline(UUID deviceId) {
        return instanceFor(deviceId) != null;
    }

    public boolean isUserOnline(UUID userId) {
        try {
            Long size = redis.opsForSet().size(userKey(userId));
            return size != null && size > 0;
        } catch (RuntimeException e) {
            return false;
        }
    }

    public Map<String, Object> describe(UUID userId) {
        return Map.of("online", isUserOnline(userId));
    }

    private static String deviceKey(UUID deviceId) { return "presence:device:" + deviceId; }
    private static String userKey(UUID userId) { return "presence:user:" + userId; }
    private static String connKey(UUID userId) { return "presence:conn:" + userId; }
}
