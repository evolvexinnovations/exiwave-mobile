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

/**
 * Live-data tools for @Exi (7 Dec): weather and general web search, so questions like "weather in
 * Hyderabad" or "latest news about X" get a real, current answer instead of the model's static
 * training-data guess. Wired as tools in {@link AssistantTools} ({@code get_weather}, {@code web_search}),
 * called only when the model asks for them. Never throws: a failed lookup returns an error the model
 * can relay, never a stack trace.
 *
 * Weather: Open-Meteo (open-meteo.com) — free, no API key, geocoding + forecast.
 * Web search: two interchangeable providers, tried in this order:
 *   1. Google Programmable Search (Custom Search JSON API) — needs BOTH
 *      {@code exiwave.assistant.google-search-api-key} and {@code exiwave.assistant.google-search-engine-id}
 *      (the Programmable Search Engine's "cx" id from programmablesearchengine.google.com).
 *   2. Tavily (tavily.com) — needs {@code exiwave.assistant.web-search-api-key}; also gives a synthesized
 *      "answer" alongside the result links, which Google's API doesn't provide.
 * Without either, the tool reports search isn't configured yet (and the model should say so rather than guess).
 */
@Component
public class WebLookup {
    private static final Logger log = LoggerFactory.getLogger(WebLookup.class);
    private final String searchKey;
    private final String googleKey;
    private final String googleCx;
    private final ObjectMapper mapper;
    private final HttpClient http;

    private final String serperKey;

    /** Without Serper (older callers and tests). */
    public WebLookup(String searchKey, String googleKey, String googleCx, ObjectMapper mapper) {
        this(searchKey, googleKey, googleCx, "", mapper);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public WebLookup(@Value("${exiwave.assistant.web-search-api-key:}") String searchKey,
                      @Value("${exiwave.assistant.google-search-api-key:}") String googleKey,
                      @Value("${exiwave.assistant.google-search-engine-id:}") String googleCx,
                      @Value("${exiwave.assistant.serper-api-key:}") String serperKey,
                      ObjectMapper mapper) {
        this.serperKey = serperKey == null ? "" : serperKey.trim();
        this.searchKey = searchKey == null ? "" : searchKey.trim();
        this.googleKey = googleKey == null ? "" : googleKey.trim();
        this.googleCx = googleCx == null ? "" : googleCx.trim();
        this.mapper = mapper;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).followRedirects(HttpClient.Redirect.NORMAL).build();
    }

    private boolean googleConfigured() { return !googleKey.isEmpty() && !googleCx.isEmpty(); }
    public boolean searchConfigured() { return !serperKey.isEmpty() || googleConfigured() || !searchKey.isEmpty(); }

    // ------------------------------------------------------------------ weather

    public Map<String, Object> weather(String place) {
        String q = place == null ? "" : place.trim();
        if (q.isEmpty()) return Map.of("ok", false, "error", "No place given.");
        try {
            JsonNode geo = get("https://geocoding-api.open-meteo.com/v1/search?name=" + enc(q) + "&count=1&language=en&format=json");
            JsonNode first = geo == null ? null : geo.path("results").path(0);
            if (first == null || first.isMissingNode()) return Map.of("ok", false, "error", "Couldn't find a place called \"" + q + "\".");
            double lat = first.path("latitude").asDouble();
            double lon = first.path("longitude").asDouble();
            String name = first.path("name").asText(q);
            String admin = first.path("admin1").asText("");
            String country = first.path("country").asText("");
            String label = String.join(", ", List.of(name, admin, country).stream().filter(s -> !s.isBlank()).toList());

            JsonNode fc = get("https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon
                    + "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,precipitation"
                    + "&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max"
                    + "&timezone=auto&forecast_days=3");
            if (fc == null) return Map.of("ok", false, "error", "Weather service didn't respond.");

            JsonNode cur = fc.path("current");
            Map<String, Object> current = Map.of(
                    "temperatureC", cur.path("temperature_2m").asDouble(),
                    "feelsCondition", wmo(cur.path("weather_code").asInt(-1)),
                    "humidityPercent", cur.path("relative_humidity_2m").asInt(),
                    "windKmh", cur.path("wind_speed_10m").asDouble(),
                    "precipitationMm", cur.path("precipitation").asDouble());

            List<Map<String, Object>> daily = new ArrayList<>();
            JsonNode d = fc.path("daily");
            JsonNode dates = d.path("time");
            for (int i = 0; i < dates.size() && i < 3; i++) {
                daily.add(Map.of(
                        "date", dates.path(i).asText(),
                        "condition", wmo(d.path("weather_code").path(i).asInt(-1)),
                        "highC", d.path("temperature_2m_max").path(i).asDouble(),
                        "lowC", d.path("temperature_2m_min").path(i).asDouble(),
                        "rainChancePercent", d.path("precipitation_probability_max").path(i).asInt(0)));
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("place", label.isBlank() ? q : label);
            out.put("current", current);
            out.put("forecast3Day", daily);
            return out;
        } catch (Exception e) {
            log.warn("weather lookup failed for '{}': {}", q, e.toString());
            return Map.of("ok", false, "error", "Weather lookup failed.");
        }
    }

    /** WMO weather_code -> short English description (open-meteo.com/en/docs — WMO Weather interpretation codes). */
    static String wmo(int code) {
        return switch (code) {
            case 0 -> "clear sky";
            case 1 -> "mainly clear";
            case 2 -> "partly cloudy";
            case 3 -> "overcast";
            case 45, 48 -> "fog";
            case 51, 53, 55 -> "drizzle";
            case 56, 57 -> "freezing drizzle";
            case 61, 63, 65 -> "rain";
            case 66, 67 -> "freezing rain";
            case 71, 73, 75 -> "snow";
            case 77 -> "snow grains";
            case 80, 81, 82 -> "rain showers";
            case 85, 86 -> "snow showers";
            case 95 -> "thunderstorm";
            case 96, 99 -> "thunderstorm with hail";
            default -> "unknown";
        };
    }

    // ------------------------------------------------------------------ web search

    /**
     * 11 Dec (owner: "fix search first"): every configured provider is tried in turn - Serper (Google results, cheapest),
     * then Google's own API (closed to new customers; refuses new projects), then Tavily - and the first that works answers.
     */
    public Map<String, Object> search(String query) {
        String q = query == null ? "" : query.trim();
        if (q.isEmpty()) return Map.of("ok", false, "error", "No search query given.");
        if (!searchConfigured()) return Map.of("ok", false, "error", "Web search isn't configured on this server yet.");
        Map<String, Object> last = null;
        if (!serperKey.isEmpty()) { last = serperSearch(q); if (Boolean.TRUE.equals(last.get("ok"))) return last; }
        if (googleConfigured()) {
            if (last != null) log.info("web search: Serper failed ({}), trying Google", last.get("error"));
            last = googleSearch(q); if (Boolean.TRUE.equals(last.get("ok"))) return last;
        }
        if (!searchKey.isEmpty()) {
            if (last != null) log.info("web search: {} - trying Tavily", last.get("error"));
            last = tavilySearch(q);
        }
        return last;
    }

    /**
     * Serper (serper.dev): Google's results as JSON, ~$1 per 1,000. Besides the links it returns Google's "answer box"
     * (e.g. today's gold rate) and knowledge panel, which the model can quote directly. Results for India by default.
     */
    private Map<String, Object> serperSearch(String q) {
        try {
            Map<String, Object> reqBody = Map.of("q", q, "gl", "in", "hl", "en", "num", 6);
            HttpRequest req = HttpRequest.newBuilder(URI.create("https://google.serper.dev/search"))
                    .timeout(Duration.ofSeconds(6)).header("Content-Type", "application/json").header("X-API-KEY", serperKey)
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(reqBody))).build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() / 100 != 2) {
                log.warn("serper search failed: HTTP {} - {}", res.statusCode(), trunc(res.body(), 200));
                return Map.of("ok", false, "error", res.statusCode() == 429 || res.statusCode() == 402 ? "Today's search limit has been reached. Try again later."
                        : "Search provider returned an error (HTTP " + res.statusCode() + ").");
            }
            return serperResult(q, mapper.readTree(res.body()));
        } catch (java.net.http.HttpTimeoutException e) {
            log.warn("serper search timed out for '{}'", q);
            return Map.of("ok", false, "error", "Search provider didn't respond in time.");
        } catch (Exception e) {
            log.warn("serper search failed for '{}': {}", q, e.toString());
            return Map.of("ok", false, "error", "Search failed.");
        }
    }

    /** Serper's JSON → the same shape as the other providers (answer + results). Package-private for tests. */
    static Map<String, Object> serperResult(String q, JsonNode j) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("query", q);
        JsonNode box = j.path("answerBox");
        String answer = !box.path("answer").asText("").isBlank() ? box.path("answer").asText("")
                : !box.path("snippet").asText("").isBlank() ? box.path("snippet").asText("") : "";
        if (answer.isBlank() && !j.path("knowledgeGraph").path("description").asText("").isBlank()) {
            answer = j.path("knowledgeGraph").path("title").asText("") + ": " + j.path("knowledgeGraph").path("description").asText("");
        }
        if (!answer.isBlank()) out.put("answer", trunc(answer, 600));
        List<Map<String, Object>> results = new ArrayList<>();
        for (JsonNode r : j.path("organic")) {
            if (results.size() >= 6) break;
            results.add(Map.of("title", r.path("title").asText(""), "url", r.path("link").asText(""),
                    "snippet", trunc(r.path("snippet").asText(""), 400)));
        }
        out.put("results", results);
        return out;
    }

    /** Google Programmable Search (Custom Search JSON API) — 10 Dec: "Google integration for searching". */
    private Map<String, Object> googleSearch(String q) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create("https://www.googleapis.com/customsearch/v1?key=" + enc(googleKey) + "&cx=" + enc(googleCx) + "&num=5&q=" + enc(q)))
                    .timeout(Duration.ofSeconds(6)).GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() / 100 != 2) {
                // 11 Dec: say WHY (it used to log only the status and tell Exi "didn't respond").
                String why = googleReason(res.body());
                log.warn("google search failed: HTTP {} - {}", res.statusCode(), why);
                return Map.of("ok", false, "error", googleError(res.statusCode()), "status", res.statusCode());
            }
            JsonNode j = mapper.readTree(res.body());
            List<Map<String, Object>> results = new ArrayList<>();
            for (JsonNode r : j.path("items")) {
                results.add(Map.of("title", r.path("title").asText(""), "url", r.path("link").asText(""),
                        "snippet", trunc(r.path("snippet").asText(""), 400)));
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("query", q);
            out.put("results", results);
            return out;
        } catch (java.net.http.HttpTimeoutException e) {
            log.warn("google search timed out for '{}'", q);
            return Map.of("ok", false, "error", "Search provider didn't respond in time.");
        } catch (Exception e) {
            log.warn("google search failed for '{}': {}", q, e.toString());
            return Map.of("ok", false, "error", "Search failed.");
        }
    }

    /** What the person (via Exi) is told when Google refuses. Pure, unit-tested. */
    static String googleError(int status) {
        return switch (status) {
            case 403 -> "Google search isn't available to this server (Google refused access).";
            case 429 -> "Today's search limit has been reached. Try again later.";
            case 400 -> "Google search isn't set up correctly on this server.";
            default -> "Search provider returned an error (HTTP " + status + ").";
        };
    }

    /** Google's own error message from its JSON body, for the server log. */
    private String googleReason(String body) {
        try { return trunc(mapper.readTree(body).path("error").path("message").asText(""), 200); } catch (Exception e) { return trunc(body, 200); }
    }

    private Map<String, Object> tavilySearch(String q) {
        try {
            Map<String, Object> reqBody = Map.of("api_key", searchKey, "query", q, "max_results", 5, "include_answer", true, "search_depth", "basic");
            HttpRequest req = HttpRequest.newBuilder(URI.create("https://api.tavily.com/search"))
                    .timeout(Duration.ofSeconds(8)).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(reqBody))).build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() / 100 != 2) {
                log.warn("web search failed: HTTP {} — {}", res.statusCode(), trunc(res.body(), 200));
                return Map.of("ok", false, "error", "Search provider returned HTTP " + res.statusCode() + ".");
            }
            JsonNode j = mapper.readTree(res.body());
            String answer = j.path("answer").asText("");
            List<Map<String, Object>> results = new ArrayList<>();
            for (JsonNode r : j.path("results")) {
                results.add(Map.of("title", r.path("title").asText(""), "url", r.path("url").asText(""),
                        "snippet", trunc(r.path("content").asText(""), 400)));
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("query", q);
            if (!answer.isBlank()) out.put("answer", answer);
            out.put("results", results);
            return out;
        } catch (Exception e) {
            log.warn("web search failed for '{}': {}", q, e.toString());
            return Map.of("ok", false, "error", "Search failed.");
        }
    }

    // ------------------------------------------------------------------ helpers

    private JsonNode get(String url) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(6)).GET().build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() / 100 != 2) { log.warn("GET {} -> HTTP {}", url, res.statusCode()); return null; }
        return mapper.readTree(res.body());
    }
    private static String enc(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8); }
    private static String trunc(String s, int n) { return s != null && s.length() > n ? s.substring(0, n) : (s == null ? "" : s); }
}
