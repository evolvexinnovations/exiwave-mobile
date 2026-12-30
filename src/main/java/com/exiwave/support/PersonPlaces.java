package com.exiwave.support;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * 30 Dec (owner): Super Admin → Help & reports shows who reported or asked for help — and, for a report about a
 * person, who was reported — with the full phone number and where they are: the place in their profile and the
 * approximate place of their last sign-in (from the sign-in's IP, the same as Users & Roles). Super admins only;
 * the callers audit every list.
 */
@Component
public class PersonPlaces {

    /**
     * profilePlace: city, state, country from the profile (or the number's country).
     * lastSignInPlace: city/region/country of the last sign-in when known (CloudFront headers; empty for sign-ins that
     * reach the API directly, which is the app's normal path), lastSignInIp: that sign-in's IP address.
     * gps*: the latest location the phone sent at a sign-in — only when the person allowed location for it (rounded
     * by the app).
     */
    public record Person(String name, String phone, String profilePlace, String lastSignInPlace, Instant lastSignInAt, String lastSignInIp,
                         Double gpsLatitude, Double gpsLongitude, Double gpsAccuracyM, Instant gpsAt) {
        /** Where they signed in last: phone GPS (if allowed), else the sign-in's place, else its IP. */
        public String signInPlace() {
            if (gpsLatitude != null && gpsLongitude != null) return bestPlace();
            if (lastSignInPlace != null) return lastSignInPlace;
            return lastSignInIp == null ? null : "IP " + lastSignInIp;
        }

        /** One line for lists: the most precise place we have, saying where it came from. */
        public String bestPlace() {
            if (gpsLatitude != null && gpsLongitude != null)
                return String.format(java.util.Locale.ROOT, "%.4f, %.4f (phone GPS%s)", gpsLatitude, gpsLongitude,
                        gpsAccuracyM == null ? "" : String.format(java.util.Locale.ROOT, ", ±%.0f m", gpsAccuracyM));
            if (lastSignInPlace != null) return lastSignInPlace + " (from sign-in)";
            if (profilePlace != null) return profilePlace + " (profile)";
            return lastSignInIp == null ? null : "IP " + lastSignInIp;
        }
    }

    private final JdbcTemplate jdbc;

    public PersonPlaces(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Map<UUID, Person> of(Collection<UUID> userIds) {
        List<UUID> ids = userIds.stream().filter(Objects::nonNull).distinct().toList();
        Map<UUID, Person> out = new HashMap<>();
        if (ids.isEmpty()) return out;
        String in = String.join(",", Collections.nCopies(ids.size(), "?"));
        Map<UUID, Object[]> signIn = new HashMap<>();
        jdbc.query("select distinct on (user_id) user_id, city, region, country, created_at, ip from login_event where user_id in (" + in
                        + ") order by user_id, created_at desc",
                rs -> { signIn.put(rs.getObject(1, UUID.class), new Object[] { place(rs.getString(2), rs.getString(3), rs.getString(4)),
                        rs.getTimestamp(5) == null ? null : rs.getTimestamp(5).toInstant(), rs.getString(6) }); }, ids.toArray());
        Map<UUID, Object[]> gps = new HashMap<>();
        jdbc.query("select distinct on (user_id) user_id, latitude, longitude, accuracy_m, coalesce(located_at, created_at) from login_event where user_id in (" + in
                        + ") and latitude is not null and longitude is not null order by user_id, coalesce(located_at, created_at) desc",
                rs -> { gps.put(rs.getObject(1, UUID.class), new Object[] { rs.getDouble(2), rs.getDouble(3), rs.getObject(4) == null ? null : rs.getDouble(4),
                        rs.getTimestamp(5) == null ? null : rs.getTimestamp(5).toInstant() }); }, ids.toArray());
        jdbc.query("select id, coalesce(nullif(display_name, ''), username, ''), phone_e164, city, state_region, country, phone_region from app_user where id in (" + in + ")",
                rs -> {
                    UUID id = rs.getObject(1, UUID.class);
                    String profile = place(rs.getString(4), rs.getString(5), rs.getString(6));
                    if (profile == null && rs.getString(7) != null) profile = "Number from " + rs.getString(7);
                    Object[] si = signIn.get(id);
                    Object[] g = gps.get(id);
                    out.put(id, new Person(rs.getString(2), rs.getString(3), profile,
                            si == null ? null : (String) si[0], si == null ? null : (Instant) si[1], si == null ? null : (String) si[2],
                            g == null ? null : (Double) g[0], g == null ? null : (Double) g[1], g == null ? null : (Double) g[2], g == null ? null : (Instant) g[3]));
                }, ids.toArray());
        return out;
    }

    static String place(String city, String region, String country) {
        String p = String.join(", ", Stream.of(city, region, country).filter(x -> x != null && !x.isBlank()).toList());
        return p.isEmpty() ? null : p;
    }
}
