package com.exiwave.music;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.official.OfficialMediaStore;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.util.*;

/**
 * 15 Dec (tester TC8): "Choose a song" opens an in-app library of royalty-free songs — name, artist, cover, length,
 * categories, search and a preview — instead of the phone's audio folders. The super admin adds tracks in the
 * console (uploaded straight to the public app bucket, served by CloudFront at a permanent URL, like announcement
 * media). Only tracks whose licence allows use in the app should be added; the licence and attribution are kept.
 */
@Service
public class MusicLibraryService {
    public static final int MAX_DURATION_MS = 10 * 60_000;
    private static final Set<String> AUDIO = Set.of("audio/mpeg", "audio/mp4", "audio/aac", "audio/x-m4a", "audio/m4a");
    private static final Set<String> COVER = Set.of("image/jpeg", "image/png", "image/webp");

    private final JdbcTemplate jdbc;
    private final ConnectAccess access;
    private final OfficialMediaStore media;
    private final AuditService audit;
    private final RateLimiter rateLimiter;

    public MusicLibraryService(JdbcTemplate jdbc, ConnectAccess access, OfficialMediaStore media, AuditService audit, RateLimiter rateLimiter) {
        this.jdbc = jdbc;
        this.access = access;
        this.media = media;
        this.audit = audit;
        this.rateLimiter = rateLimiter;
    }

    public record Track(UUID id, String title, String artist, String category, int durationMs, String audioUrl, String coverUrl,
                        String licence, String attribution, boolean active) {}
    public record Category(String name, long count) {}
    public record Library(List<Category> categories, List<Track> tracks) {}
    public record NewTrack(String title, String artist, String category, Integer durationMs, String audioKey, String coverKey,
                           String licence, String attribution) {}

    // ------------------------------------------------------------------ app

    /** Active tracks, newest first; optional category and search (title or artist). Max 200. */
    @Transactional(readOnly = true)
    public Library library(AuthenticatedUser me, String category, String query) {
        rateLimiter.check("music:list:" + me.userId(), 300, Duration.ofHours(1));
        List<Category> cats = jdbc.query("select category, count(*) n from music_track where active group by category order by category",
                (rs, i) -> new Category(rs.getString(1), rs.getLong(2)));
        StringBuilder sql = new StringBuilder("select * from music_track where active");
        List<Object> args = new ArrayList<>();
        String cat = clean(category, 40);
        if (cat != null) { sql.append(" and category = ?"); args.add(cat); }
        String q = clean(query, 60);
        if (q != null) {
            String like = "%" + q.toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            sql.append(" and (lower(title) like ? or lower(artist) like ?)");
            args.add(like); args.add(like);
        }
        sql.append(" order by created_at desc limit 200");
        return new Library(cats, jdbc.query(sql.toString(), (rs, i) -> track(rs), args.toArray()));
    }

    /** The app used a track for a status (popularity only; no user is recorded). */
    @Transactional
    public void used(AuthenticatedUser me, UUID id) {
        rateLimiter.check("music:use:" + me.userId(), 120, Duration.ofHours(1));
        jdbc.update("update music_track set uses = uses + 1 where id = ? and active", id);
    }

    // ------------------------------------------------------------------ super admin (console)

    /** A presigned PUT for a track's audio ("audio") or cover image ("cover"). */
    public Map<String, Object> presign(AuthenticatedUser me, String kind, String contentType) {
        access.requireSuperAdmin(me);
        if (!media.enabled()) throw ApiException.badRequest("Media uploads aren't configured on this server.");
        String ct = contentType == null ? "" : contentType.trim().toLowerCase(Locale.ROOT);
        boolean audio = "audio".equals(kind);
        if (!audio && !"cover".equals(kind)) throw ApiException.badRequest("kind must be audio or cover.");
        if (audio ? !AUDIO.contains(ct) : !COVER.contains(ct)) throw ApiException.badRequest("Unsupported file type: " + contentType);
        String ext = switch (ct) {
            case "audio/mpeg" -> "mp3";
            case "audio/aac" -> "aac";
            case "audio/mp4", "audio/x-m4a", "audio/m4a" -> "m4a";
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            default -> "jpg";
        };
        String key = media.newMusicKey(audio ? "tracks" : "covers", ext);
        return Map.of("key", key, "uploadUrl", media.presignPut(key, ct, Duration.ofMinutes(15)).toString(), "publicUrl", media.publicUrl(key));
    }

    @Transactional
    public Track add(AuthenticatedUser me, NewTrack req) {
        access.requireSuperAdmin(me);
        if (req == null) throw ApiException.badRequest("Missing track.");
        String title = required(req.title(), 120, "Title");
        String artist = required(req.artist(), 120, "Artist");
        String category = required(req.category(), 40, "Category");
        String licence = required(req.licence(), 200, "Licence");
        String attribution = clean(req.attribution(), 300);
        int duration = req.durationMs() == null ? 0 : req.durationMs();
        if (duration <= 0 || duration > MAX_DURATION_MS) throw ApiException.badRequest("Length must be between 1 second and 10 minutes.");
        String audioKey = key(req.audioKey(), "official/music/tracks/", "audio");
        String coverKey = req.coverKey() == null || req.coverKey().isBlank() ? null : key(req.coverKey(), "official/music/covers/", "cover");
        UUID id = UUID.randomUUID();
        jdbc.update("insert into music_track (id, title, artist, category, duration_ms, audio_key, cover_key, licence, attribution, created_by) values (?,?,?,?,?,?,?,?,?,?)",
                id, title, artist, category, duration, audioKey, coverKey, licence, attribution, me.userId());
        audit.success(me.userId(), me.deviceId(), "MUSIC_TRACK_ADDED", "music_track", id.toString());
        return get(id);
    }

    /** Everything, including hidden tracks (console list). */
    @Transactional(readOnly = true)
    public List<Track> all(AuthenticatedUser me) {
        access.requireSuperAdmin(me);
        return jdbc.query("select * from music_track order by created_at desc limit 1000", (rs, i) -> track(rs));
    }

    /** Hide (or show again) a track. Statuses already posted keep their own copy of the audio. */
    @Transactional
    public Track setActive(AuthenticatedUser me, UUID id, boolean active) {
        access.requireSuperAdmin(me);
        if (jdbc.update("update music_track set active = ? where id = ?", active, id) == 0) throw ApiException.notFound("Track");
        audit.success(me.userId(), me.deviceId(), active ? "MUSIC_TRACK_SHOWN" : "MUSIC_TRACK_HIDDEN", "music_track", id.toString());
        return get(id);
    }

    // ------------------------------------------------------------------ helpers

    private Track get(UUID id) {
        return jdbc.query("select * from music_track where id = ?", (rs, i) -> track(rs), id).stream().findFirst().orElseThrow(() -> ApiException.notFound("Track"));
    }

    private Track track(java.sql.ResultSet rs) throws java.sql.SQLException {
        String cover = rs.getString("cover_key");
        return new Track(rs.getObject("id", UUID.class), rs.getString("title"), rs.getString("artist"), rs.getString("category"),
                rs.getInt("duration_ms"), media.publicUrl(rs.getString("audio_key")), cover == null ? null : media.publicUrl(cover),
                rs.getString("licence"), rs.getString("attribution"), rs.getBoolean("active"));
    }

    private String key(String key, String prefix, String what) {
        String k = key == null ? "" : key.trim();
        if (!k.startsWith(prefix) || k.contains("..")) throw ApiException.badRequest("That " + what + " isn't a song-library upload.");
        if (media.enabled() && media.size(k) <= 0) throw ApiException.badRequest("The " + what + " upload didn't finish - please attach the file again.");
        return k;
    }

    private static String required(String v, int max, String what) {
        String c = clean(v, max);
        if (c == null) throw ApiException.badRequest(what + " is required.");
        return c;
    }

    private static String clean(String v, int max) {
        if (v == null) return null;
        String t = v.trim().replaceAll("\\s+", " ");
        if (t.isEmpty()) return null;
        if (t.length() > max) throw ApiException.badRequest("Too long (max " + max + " characters).");
        return t;
    }
}
