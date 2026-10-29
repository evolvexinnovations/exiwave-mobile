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
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/**
 * "Play … on YouTube / Spotify" for Exi. The app plays it inside ExiWave (its in-app player), so this
 * only has to say WHAT to play:
 *  - YouTube: with {@code exiwave.assistant.youtube-api-key} set, the official YouTube Data API picks the
 *    top embeddable video so playback starts straight away; without a key the player opens YouTube's
 *    search for the query and the user taps a result (still inside ExiWave).
 *  - Spotify: the Spotify web player inside the app, opened on the search (Spotify allows full playback only
 *    for signed-in accounts; long-press in the app hands off to the Spotify app).
 * Never throws: a failed lookup just means "search" instead of "play this video".
 */
@Component
public class MediaSearch {
    private static final Logger log = LoggerFactory.getLogger(MediaSearch.class);
    static final int MAX_QUERY = 120;

    public record Video(String id, String title, String channel) {}

    private final String youtubeKey;
    private final ObjectMapper mapper;
    private final HttpClient http;

    public MediaSearch(@Value("${exiwave.assistant.youtube-api-key:}") String youtubeKey, ObjectMapper mapper) {
        this.youtubeKey = youtubeKey == null ? "" : youtubeKey.trim();
        this.mapper = mapper;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).followRedirects(HttpClient.Redirect.NORMAL).build();
    }

    /** No lookups (tests / servers without a key). */
    public static MediaSearch disabled() { return new MediaSearch("", new ObjectMapper()); }

    public boolean youtubeLookupEnabled() { return !youtubeKey.isEmpty(); }

    static String clean(String q) {
        String s = q == null ? "" : q.replaceAll("[\\p{Cntrl}]", " ").replaceAll("\\s+", " ").trim();
        return s.length() > MAX_QUERY ? s.substring(0, MAX_QUERY) : s;
    }

    static String enc(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20"); }

    /** Top embeddable YouTube video for the query, when a key is configured. */
    public Optional<Video> topYoutubeVideo(String query) {
        String q = clean(query);
        if (q.isEmpty() || youtubeKey.isEmpty()) return Optional.empty();
        try {
            URI uri = URI.create("https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&videoEmbeddable=true&safeSearch=moderate&q="
                    + enc(q) + "&key=" + enc(youtubeKey));
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(4)).GET().build(), HttpResponse.BodyHandlers.ofString());
            if (r.statusCode() != 200) { log.warn("YouTube search returned HTTP {}", r.statusCode()); return Optional.empty(); }
            return parseYoutube(mapper.readTree(r.body()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        } catch (Exception e) {
            log.warn("YouTube search failed: {}", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }

    static Optional<Video> parseYoutube(JsonNode root) {
        for (JsonNode item : root.path("items")) {
            String id = item.path("id").path("videoId").asText("");
            if (id.matches("[A-Za-z0-9_-]{6,20}")) {
                return Optional.of(new Video(id, item.path("snippet").path("title").asText(""), item.path("snippet").path("channelTitle").asText("")));
            }
        }
        return Optional.empty();
    }

    /** Data for the app's in-Exi player (action {@code youtube.handoff} / {@code spotify.handoff}). */
    public Map<String, Object> data(String service, String query) {
        String q = clean(query);
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("query", q);
        if ("spotify".equals(service)) {
            d.put("uri", "spotify:search:" + enc(q));
            d.put("url", "https://open.spotify.com/search/" + enc(q));
            d.put("note", "Plays in ExiWave's Spotify player; hold to open the Spotify app.");
            return d;
        }
        Optional<Video> v = topYoutubeVideo(q);
        if (v.isPresent()) {
            d.put("videoId", v.get().id());
            d.put("title", v.get().title());
            d.put("channel", v.get().channel());
            d.put("url", "https://m.youtube.com/watch?v=" + v.get().id());
        } else {
            d.put("url", "https://m.youtube.com/results?search_query=" + enc(q));
        }
        d.put("note", "Plays in ExiWave's YouTube player; hold to open the YouTube app.");
        return d;
    }
}
