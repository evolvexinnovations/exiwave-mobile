package com.exiwave.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * "Play … on YouTube / Spotify" for Exi. The app plays it inside ExiWave (its in-app player), so this
 * only has to say WHAT to play:
 *  - YouTube: with {@code exiwave.assistant.youtube-api-key} set, the official YouTube Data API picks the
 *    top embeddable video so playback starts straight away; without a key the player opens YouTube's
 *    search for the query and the user taps a result (still inside ExiWave).
 *  - Spotify: with {@code exiwave.assistant.spotify-client-id/-secret} set, the Spotify Web API (app-only
 *    "client credentials" token, no user login) picks the top track, so the player opens that song; without
 *    them it opens Spotify's search. Full playback needs the listener signed in to Spotify (Spotify's rule);
 *    long-press in the app hands off to the Spotify app.
 * Never throws: a failed lookup just means "search" instead of "play this video".
 */
@Component
public class MediaSearch {
    private static final Logger log = LoggerFactory.getLogger(MediaSearch.class);
    static final int MAX_QUERY = 120;
    /** How many results the in-chat player gets: the first plays, the rest are "related songs" and the fallback when a video can't be embedded. */
    static final int MAX_RESULTS = 8;

    public record Video(String id, String title, String channel) {}
    public record Track(String id, String title, String artist) {}

    private final String youtubeKey;
    private final String spotifyId;
    private final String spotifySecret;
    private final ObjectMapper mapper;
    private final HttpClient http;
    private final URI spotifyAccounts;
    private final URI spotifyApi;
    private volatile String spotifyToken;
    private volatile long spotifyTokenExpiresAt;

    @org.springframework.beans.factory.annotation.Autowired
    public MediaSearch(@Value("${exiwave.assistant.youtube-api-key:}") String youtubeKey,
                       @Value("${exiwave.assistant.spotify-client-id:}") String spotifyId,
                       @Value("${exiwave.assistant.spotify-client-secret:}") String spotifySecret,
                       ObjectMapper mapper) {
        this(youtubeKey, spotifyId, spotifySecret, mapper, URI.create("https://accounts.spotify.com/api/token"), URI.create("https://api.spotify.com/v1/search"));
    }

    MediaSearch(String youtubeKey, String spotifyId, String spotifySecret, ObjectMapper mapper, URI spotifyAccounts, URI spotifyApi) {
        this.youtubeKey = youtubeKey == null ? "" : youtubeKey.trim();
        this.spotifyId = spotifyId == null ? "" : spotifyId.trim();
        this.spotifySecret = spotifySecret == null ? "" : spotifySecret.trim();
        this.mapper = mapper;
        this.spotifyAccounts = spotifyAccounts;
        this.spotifyApi = spotifyApi;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).followRedirects(HttpClient.Redirect.NORMAL).build();
    }

    public MediaSearch(String youtubeKey, ObjectMapper mapper) { this(youtubeKey, "", "", mapper); }

    /** No lookups (tests / servers without a key). */
    public static MediaSearch disabled() { return new MediaSearch("", new ObjectMapper()); }

    public boolean youtubeLookupEnabled() { return !youtubeKey.isEmpty(); }
    public boolean spotifyLookupEnabled() { return !spotifyId.isEmpty() && !spotifySecret.isEmpty(); }

    /** Top Spotify track for the query (app-only token, cached until shortly before it expires). */
    public Optional<Track> topSpotifyTrack(String query) {
        return spotifyTracks(query).stream().findFirst();
    }

    /** Top Spotify tracks for the query (at most {@link #MAX_RESULTS}); empty when not configured or on failure. */
    public List<Track> spotifyTracks(String query) {
        String q = clean(query);
        if (q.isEmpty() || !spotifyLookupEnabled()) return List.of();
        try {
            String token = spotifyToken();
            if (token == null) return List.of();
            URI uri = URI.create(spotifyApi + "?type=track&limit=" + MAX_RESULTS + "&market=IN&q=" + enc(q));
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(4))
                    .header("Authorization", "Bearer " + token).GET().build(), HttpResponse.BodyHandlers.ofString());
            if (r.statusCode() == 401) { spotifyToken = null; return List.of(); }
            if (r.statusCode() != 200) { log.warn("Spotify search returned HTTP {}", r.statusCode()); return List.of(); }
            return parseSpotifyAll(mapper.readTree(r.body()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return List.of();
        } catch (Exception e) {
            log.warn("Spotify search failed: {}", e.getClass().getSimpleName());
            return List.of();
        }
    }

    private String spotifyToken() throws Exception {
        String t = spotifyToken;
        if (t != null && System.currentTimeMillis() < spotifyTokenExpiresAt) return t;
        synchronized (this) {
            if (spotifyToken != null && System.currentTimeMillis() < spotifyTokenExpiresAt) return spotifyToken;
            String basic = java.util.Base64.getEncoder().encodeToString((spotifyId + ":" + spotifySecret).getBytes(StandardCharsets.UTF_8));
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(spotifyAccounts).timeout(Duration.ofSeconds(4))
                    .header("Authorization", "Basic " + basic).header("Content-Type", "application/x-www-form-urlencoded")
                    .POST(HttpRequest.BodyPublishers.ofString("grant_type=client_credentials")).build(), HttpResponse.BodyHandlers.ofString());
            if (r.statusCode() != 200) { log.warn("Spotify token request returned HTTP {}", r.statusCode()); return null; }
            JsonNode n = mapper.readTree(r.body());
            String token = n.path("access_token").asText("");
            if (token.isEmpty()) return null;
            long ttl = Math.max(60, n.path("expires_in").asLong(3600));
            spotifyToken = token;
            spotifyTokenExpiresAt = System.currentTimeMillis() + (ttl - 60) * 1000;
            return token;
        }
    }

    static Optional<Track> parseSpotify(JsonNode root) {
        return parseSpotifyAll(root).stream().findFirst();
    }

    static List<Track> parseSpotifyAll(JsonNode root) {
        List<Track> out = new ArrayList<>();
        for (JsonNode item : root.path("tracks").path("items")) {
            String id = item.path("id").asText("");
            if (!id.matches("[A-Za-z0-9]{10,40}")) continue;
            StringBuilder artists = new StringBuilder();
            for (JsonNode a : item.path("artists")) { if (artists.length() > 0) artists.append(", "); artists.append(a.path("name").asText("")); }
            out.add(new Track(id, item.path("name").asText(""), artists.toString()));
            if (out.size() >= MAX_RESULTS) break;
        }
        return out;
    }

    static String clean(String q) {
        String s = q == null ? "" : q.replaceAll("[\\p{Cntrl}]", " ").replaceAll("\\s+", " ").trim();
        return s.length() > MAX_QUERY ? s.substring(0, MAX_QUERY) : s;
    }

    static String enc(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20"); }

    /** Top embeddable YouTube video for the query, when a key is configured. */
    public Optional<Video> topYoutubeVideo(String query) {
        return youtubeVideos(query).stream().findFirst();
    }

    /** Top embeddable YouTube videos for the query (at most {@link #MAX_RESULTS}); empty without a key or on failure. */
    public List<Video> youtubeVideos(String query) {
        String q = clean(query);
        if (q.isEmpty() || youtubeKey.isEmpty()) return List.of();
        try {
            URI uri = URI.create("https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=" + MAX_RESULTS + "&videoEmbeddable=true&videoSyndicated=true&safeSearch=moderate&q="
                    + enc(q) + "&key=" + enc(youtubeKey));
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(4)).GET().build(), HttpResponse.BodyHandlers.ofString());
            if (r.statusCode() != 200) { log.warn("YouTube search returned HTTP {}", r.statusCode()); return List.of(); }
            return parseYoutubeAll(mapper.readTree(r.body()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return List.of();
        } catch (Exception e) {
            log.warn("YouTube search failed: {}", e.getClass().getSimpleName());
            return List.of();
        }
    }

    static Optional<Video> parseYoutube(JsonNode root) {
        return parseYoutubeAll(root).stream().findFirst();
    }

    static List<Video> parseYoutubeAll(JsonNode root) {
        List<Video> out = new ArrayList<>();
        for (JsonNode item : root.path("items")) {
            String id = item.path("id").path("videoId").asText("");
            if (id.matches("[A-Za-z0-9_-]{6,20}")) {
                out.add(new Video(id, item.path("snippet").path("title").asText(""), item.path("snippet").path("channelTitle").asText("")));
                if (out.size() >= MAX_RESULTS) break;
            }
        }
        return out;
    }

    /** Data for the app's in-Exi player (action {@code youtube.handoff} / {@code spotify.handoff}). */
    public Map<String, Object> data(String service, String query) {
        String q = clean(query);
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("query", q);
        if ("spotify".equals(service)) {
            List<Track> all = spotifyTracks(q);
            Optional<Track> t = all.stream().findFirst();
            if (t.isPresent()) {
                d.put("trackId", t.get().id());
                d.put("title", t.get().title());
                d.put("artist", t.get().artist());
                d.put("uri", "spotify:track:" + t.get().id());
                d.put("url", "https://open.spotify.com/track/" + t.get().id());
                // The rest play in the same in-chat player (skip / "related songs").
                d.put("tracks", all.stream().map(x -> Map.of("trackId", x.id(), "title", x.title(), "artist", x.artist())).toList());
            } else {
                d.put("uri", "spotify:search:" + enc(q));
                d.put("url", "https://open.spotify.com/search/" + enc(q));
            }
            d.put("note", "Plays in ExiWave's Spotify player; hold to open the Spotify app.");
            return d;
        }
        List<Video> vids = youtubeVideos(q);
        Optional<Video> v = vids.stream().findFirst();
        if (v.isPresent()) {
            d.put("videoId", v.get().id());
            d.put("title", v.get().title());
            d.put("channel", v.get().channel());
            d.put("url", "https://m.youtube.com/watch?v=" + v.get().id());
            // Related songs for the in-chat player, and the fallback when the owner blocked embedding of one.
            d.put("videos", vids.stream().map(x -> Map.of("videoId", x.id(), "title", x.title(), "channel", x.channel())).toList());
        } else {
            d.put("url", "https://m.youtube.com/results?search_query=" + enc(q));
        }
        d.put("note", "Plays in ExiWave's YouTube player; hold to open the YouTube app.");
        return d;
    }
}
