package com.exiwave.assistant.images;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

import java.net.URI;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/**
 * POST {base}/images/generations — the OpenAI images API, also offered by Together AI, OpenRouter-style gateways
 * and others. Low-cost models work well for chat images, e.g. Together "black-forest-labs/FLUX.1-schnell"
 * or OpenAI "gpt-image-1-mini" (quality low). Provider-specific fields (steps, quality, width/height…) go in
 * {@code extraJson}. Accepts b64_json or a URL in the answer; a URL is downloaded once (https only, ≤ 6 MB).
 * Neither the prompt nor the image is logged or stored.
 */
public class OpenAiCompatibleImageProvider implements ImageProvider {
    private static final Logger log = LoggerFactory.getLogger(OpenAiCompatibleImageProvider.class);
    static final int MAX_BYTES = 6 * 1024 * 1024;

    private final RestClient client;
    private final RestClient download;
    private final String model;
    private final String size;
    private final Map<String, Object> extra;

    @SuppressWarnings("unchecked")
    public OpenAiCompatibleImageProvider(String baseUrl, String apiKey, String model, String size, String extraJson, Duration timeout, ObjectMapper mapper) {
        var f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(5));
        f.setReadTimeout(timeout);
        this.client = RestClient.builder().baseUrl(baseUrl).requestFactory(f).defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey).build();
        this.download = RestClient.builder().requestFactory(f).build();
        this.model = model;
        this.size = size;
        Map<String, Object> x = Map.of();
        if (extraJson != null && !extraJson.isBlank()) {
            try { x = mapper.readValue(extraJson, Map.class); } catch (Exception e) { log.warn("exiwave.assistant.images.extra-json is not valid JSON; ignored"); }
        }
        this.extra = x;
    }

    @Override public boolean enabled() { return true; }

    @Override
    public Optional<Image> generate(String prompt) {
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("model", model);
            body.put("prompt", prompt);
            body.put("n", 1);
            if (size != null && !size.isBlank()) body.put("size", size);
            body.putAll(extra);
            JsonNode res = client.post().uri("/images/generations").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(JsonNode.class);
            JsonNode first = res == null ? null : res.path("data").path(0);
            if (first == null || first.isMissingNode()) { log.warn("exi image: empty answer from provider"); return Optional.empty(); }
            byte[] bytes = null;
            String b64 = first.path("b64_json").asText(null);
            if (b64 == null) b64 = first.path("base64").asText(null);
            if (b64 != null && !b64.isBlank()) bytes = Base64.getDecoder().decode(b64.replaceAll("\\s", ""));
            else {
                String url = first.path("url").asText(null);
                if (url != null && url.startsWith("https://")) bytes = download.get().uri(URI.create(url)).retrieve().body(byte[].class);
            }
            if (bytes == null || bytes.length == 0 || bytes.length > MAX_BYTES) { log.warn("exi image: no usable image in answer"); return Optional.empty(); }
            String mime = mime(bytes);
            if (mime == null) { log.warn("exi image: answer is not an image"); return Optional.empty(); }
            return Optional.of(new Image(bytes, mime));
        } catch (org.springframework.web.client.RestClientResponseException e) {
            // Status only: the provider's body may echo the prompt.
            log.warn("exi image: provider answered HTTP {}", e.getStatusCode().value());
            return Optional.empty();
        } catch (Exception e) {
            log.warn("exi image: provider unreachable ({})", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }

    /** PNG / JPEG / WebP by magic bytes; anything else is refused. */
    static String mime(byte[] b) {
        if (b.length > 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
        if (b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) return "image/jpeg";
        if (b.length > 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return "image/webp";
        return null;
    }
}
