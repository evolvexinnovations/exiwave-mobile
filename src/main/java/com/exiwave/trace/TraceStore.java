package com.exiwave.trace;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Sign-in history, private address and forward origins (3 Dec 2026). Plain SQL: small tables, written once,
 * read rarely (Settings → Login activity, and the audited super-admin view).
 */
@Repository
public class TraceStore {
    private final JdbcTemplate jdbc;

    public TraceStore(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    // ---------------------------------------------------------------- sign-ins

    public record LoginEvent(UUID id, UUID deviceId, String method, String ip, String city, String region, String country,
                             String userAgent, Double latitude, Double longitude, Double accuracyM, Instant locatedAt, Instant createdAt) {}

    public void recordLogin(UUID userId, UUID deviceId, UUID sessionId, String method, String ip, String city, String region,
                            String country, String userAgent, Instant at) {
        jdbc.update("insert into login_event (id, user_id, device_id, session_id, method, ip, city, region, country, user_agent, created_at) values (?,?,?,?,?,?,?,?,?,?,?)",
                UUID.randomUUID(), userId, deviceId, sessionId, method, ip, city, region, country, userAgent, Timestamp.from(at));
    }

    /** GPS for this device's latest sign-in that has none yet (sent once, right after sign-in, if allowed). */
    public boolean setLocation(UUID userId, UUID deviceId, double lat, double lng, Double accuracyM, Instant at) {
        return jdbc.update("""
                update login_event set latitude = ?, longitude = ?, accuracy_m = ?, located_at = ?
                 where id = (select id from login_event where user_id = ? and device_id = ? and latitude is null order by created_at desc limit 1)""",
                lat, lng, accuracyM, Timestamp.from(at), userId, deviceId) > 0;
    }

    public List<LoginEvent> logins(UUID userId, int limit) {
        return jdbc.query("""
                select id, device_id, method, ip, city, region, country, user_agent, latitude, longitude, accuracy_m, located_at, created_at
                  from login_event where user_id = ? order by created_at desc limit ?""",
                (rs, i) -> new LoginEvent(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
                        rs.getString(6), rs.getString(7), rs.getString(8), (Double) rs.getObject(9), (Double) rs.getObject(10), (Double) rs.getObject(11),
                        ts(rs.getTimestamp(12)), ts(rs.getTimestamp(13))),
                userId, limit);
    }

    // ---------------------------------------------------------------- address

    public record PrivateDetails(String addressLine, String city, String state, String postalCode, String country, Instant updatedAt) {}

    public Optional<PrivateDetails> details(UUID userId) {
        return jdbc.query("select address_line, city, state, postal_code, country, updated_at from user_private_details where user_id = ?",
                (rs, i) -> new PrivateDetails(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), ts(rs.getTimestamp(6))),
                userId).stream().findFirst();
    }

    public void saveDetails(UUID userId, PrivateDetails d, Instant at) {
        jdbc.update("""
                insert into user_private_details (user_id, address_line, city, state, postal_code, country, updated_at) values (?,?,?,?,?,?,?)
                on conflict (user_id) do update set address_line = excluded.address_line, city = excluded.city, state = excluded.state,
                  postal_code = excluded.postal_code, country = excluded.country, updated_at = excluded.updated_at""",
                userId, d.addressLine(), d.city(), d.state(), d.postalCode(), d.country(), Timestamp.from(at));
    }

    // ---------------------------------------------------------------- forwards

    public record ForwardEvent(UUID forwarderUserId, String clientMessageId, UUID toUserId, UUID toGroupId, int hops, Instant at) {}
    public record ForwardOrigin(UUID id, UUID originUserId, String sourceMessageId, Instant createdAt) {}

    /** The origin row for (originator, their message id); created on first forward. */
    public UUID originFor(UUID originUserId, String sourceMessageId, Instant at) {
        jdbc.update("insert into forward_origin (id, origin_user_id, source_message_id, created_at) values (?,?,?,?) on conflict (origin_user_id, source_message_id) do nothing",
                UUID.randomUUID(), originUserId, sourceMessageId, Timestamp.from(at));
        return jdbc.queryForObject("select id from forward_origin where origin_user_id = ? and source_message_id = ?", UUID.class, originUserId, sourceMessageId);
    }

    public Optional<ForwardOrigin> origin(UUID id) {
        return jdbc.query("select id, origin_user_id, source_message_id, created_at from forward_origin where id = ?",
                (rs, i) -> new ForwardOrigin(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), ts(rs.getTimestamp(4))), id)
                .stream().findFirst();
    }

    public UUID recordForward(UUID originId, UUID forwarder, String clientMessageId, UUID toUser, UUID toGroup, int hops, Instant at) {
        UUID id = UUID.randomUUID();
        jdbc.update("insert into forward_event (id, origin_id, forwarder_user_id, client_message_id, to_user_id, to_group_id, hops, created_at) values (?,?,?,?,?,?,?,?)",
                id, originId, forwarder, clientMessageId, toUser, toGroup, hops, Timestamp.from(at));
        return id;
    }

    public List<ForwardEvent> forwards(UUID originId, int limit) {
        return jdbc.query("select forwarder_user_id, client_message_id, to_user_id, to_group_id, hops, created_at from forward_event where origin_id = ? order by created_at limit ?",
                (rs, i) -> new ForwardEvent(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getObject(4, UUID.class), rs.getInt(5), ts(rs.getTimestamp(6))),
                originId, limit);
    }

    public Map<String, Object> forwardCounts(UUID userId) {
        return jdbc.queryForMap("""
                select (select count(*) from forward_origin where origin_user_id = ?) as originated,
                       (select count(*) from forward_event where forwarder_user_id = ?) as forwarded""", userId, userId);
    }

    /** Account deletion: everything here about the person goes. */
    public void erase(UUID userId) {
        jdbc.update("delete from login_event where user_id = ?", userId);
        jdbc.update("delete from user_private_details where user_id = ?", userId);
        jdbc.update("delete from forward_event where forwarder_user_id = ?", userId);
        jdbc.update("delete from forward_origin where origin_user_id = ?", userId);
    }

    private static Instant ts(Timestamp t) { return t == null ? null : t.toInstant(); }
}
