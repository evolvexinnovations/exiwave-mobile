package com.exiwave.gifs;

import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * GIF and sticker search. The server proxies the provider so its key never ships inside the apps.
 * Only the search words leave the server (never who asked); the GIF a person picks travels inside the
 * end-to-end encrypted message, so the server never learns which one was sent. Without a key
 * configured every call answers {@code available:false}. Never throws for provider trouble.
 */
@Service
public class GifService {
    private static final Logger log = LoggerFactory.getLogger(GifService.class);
    static final int MAX_LIMIT = 50;
    static final int MAX_QUERY = 100;
    /** Items whose re-sendable animation is bigger than this are skipped (the phone re-sends it as an encrypted image). */
    static final long MAX_GIF_BYTES = 3L * 1024 * 1024;
    static final Duration TRENDING_TTL = Duration.ofMinutes(5);

    public enum Kind { GIFS("gifs"), STICKERS("stickers"); final String path; Kind(String p) { this.path = p; } }

    /**
     * @param url        the animation to play: mp4 for GIFs (smaller), animated webp/gif for stickers (keeps transparency)
     * @param previewUrl small animated preview for the picker grid
     * @param gifUrl     an animated image the phone can download and re-send as an encrypted image attachment
     */
    public record Item(String id, String url, String previewUrl, int width, int height, String title,
                       String gifUrl, String gifMime, Long gifBytes) {}
    public record Result(boolean available, List<Item> items) {
        static Result unavailable() { return new Result(false, List.of()); }
    }

    private record Cached(Result result, Instant until) {}

    private final String apiKey;
    private final String rating;
    private final URI baseUrl;
    private final ObjectMapper mapper;
    private final RateLimiter rateLimiter;
    private final Clock clock;
    private final HttpClient http;
    private final Map<String, Cached> trendingCache = new ConcurrentHashMap<>();

    public GifService(@Value("${exiwave.gifs.giphy-api-key:}") String apiKey,
                      @Value("${exiwave.gifs.rating:pg-13}") String rating,
                      @Value("${exiwave.gifs.base-url:https://api.giphy.com/v1/}") String baseUrl,
                      ObjectMapper mapper, RateLimiter rateLimiter, Clock clock) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.rating = rating == null || rating.isBlank() ? "pg-13" : rating.trim();
        this.baseUrl = URI.create(baseUrl.endsWith("/") ? baseUrl : baseUrl + "/");
        this.mapper = mapper;
        this.rateLimiter = rateLimiter;
        this.clock = clock;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).followRedirects(HttpClient.Redirect.NORMAL).build();
    }

    public boolean enabled() { return !apiKey.isEmpty(); }

    public Result search(AuthenticatedUser me, Kind kind, String q, int limit) {
        if (!enabled()) return Result.unavailable();
        rateLimiter.check("gifs:search:" + me.userId(), 120, Duration.ofMinutes(1));
        String query = q == null ? "" : q.strip();
        if (query.length() > MAX_QUERY) query = query.substring(0, MAX_QUERY);
        if (query.isEmpty()) return new Result(true, List.of());
        return fetch(kind.path + "/search", "&q=" + URLEncoder.encode(query, StandardCharsets.UTF_8), clamp(limit), kind);
    }

    public Result trending(AuthenticatedUser me, Kind kind, int limit) {
        if (!enabled()) return Result.unavailable();
        rateLimiter.check("gifs:trending:" + me.userId(), 120, Duration.ofMinutes(1));
        int n = clamp(limit);
        String key = kind + ":" + n;
        Instant now = clock.instant();
        Cached c = trendingCache.get(key);
        if (c != null && c.until().isAfter(now)) return c.result();
        Result r = fetch(kind.path + "/trending", "", n, kind);
        if (r.available()) trendingCache.put(key, new Cached(r, now.plus(TRENDING_TTL)));
        return r;
    }

    private static int clamp(int limit) { return Math.max(1, Math.min(limit <= 0 ? 24 : limit, MAX_LIMIT)); }

    private Result fetch(String path, String extra, int limit, Kind kind) {
        try {
            URI uri = baseUrl.resolve(path + "?api_key=" + URLEncoder.encode(apiKey, StandardCharsets.UTF_8) + "&limit=" + limit
                    + "&rating=" + URLEncoder.encode(rating, StandardCharsets.UTF_8) + "&bundle=messaging_non_clips" + extra);
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(4)).GET().build(), HttpResponse.BodyHandlers.ofString());
            if (r.statusCode() != 200) {
                log.warn("GIF provider returned HTTP {}", r.statusCode());   // never log the URL: it carries the key
                return Result.unavailable();
            }
            return new Result(true, parse(mapper.readTree(r.body()), kind));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Result.unavailable();
        } catch (Exception e) {
            log.warn("GIF lookup failed: {}", e.getClass().getSimpleName());
            return Result.unavailable();
        }
    }

    /** Maps the provider's response to our items. Package-private for tests. */
    static List<Item> parse(JsonNode root, Kind kind) {
        List<Item> out = new ArrayList<>();
        for (JsonNode g : root.path("data")) {
            JsonNode images = g.path("images");
            JsonNode original = images.path("original");
            String id = text(g, "id");
            String url = kind == Kind.STICKERS ? first(text(original, "webp"), text(original, "url"))
                    : first(text(original, "mp4"), text(images.path("original_mp4"), "mp4"), text(original, "url"));
            String preview = first(text(images.path("fixed_width_small"), "webp"), text(images.path("fixed_width_small"), "url"),
                    text(images.path("preview_gif"), "url"), text(images.path("fixed_width"), "url"));
            JsonNode fw = images.path("fixed_width");
            String gifUrl; String gifMime; Long gifBytes;
            if (text(fw, "webp") != null) { gifUrl = text(fw, "webp"); gifMime = "image/webp"; gifBytes = number(fw, "webp_size"); }
            else { gifUrl = text(fw, "url"); gifMime = gifUrl == null ? null : "image/gif"; gifBytes = number(fw, "size"); }
            if (id == null || url == null) continue;
            if (gifBytes != null && gifBytes > MAX_GIF_BYTES) continue;
            int w = (int) num(original, "width"), h = (int) num(original, "height");
            out.add(new Item(id, url, preview == null ? url : preview, w, h, g.path("title").asText(""), gifUrl, gifMime, gifBytes));
        }
        return out;
    }

    private static String text(JsonNode n, String field) {
        JsonNode v = n.path(field);
        return v.isTextual() && !v.asText().isBlank() ? v.asText() : null;
    }

    private static String first(String... values) {
        for (String v : values) if (v != null) return v;
        return null;
    }

    /** The provider sends sizes as strings ("12345"); tolerate numbers too. */
    private static Long number(JsonNode n, String field) {
        JsonNode v = n.path(field);
        if (v.isNumber()) return v.asLong();
        if (v.isTextual()) { try { return Long.parseLong(v.asText().trim()); } catch (NumberFormatException e) { return null; } }
        return null;
    }

    private static long num(JsonNode n, String field) { Long v = number(n, field); return v == null ? 0 : v; }
}
