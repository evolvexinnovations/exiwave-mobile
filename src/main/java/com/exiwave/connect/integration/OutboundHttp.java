package com.exiwave.connect.integration;

import com.exiwave.connect.ConnectProperties;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.net.*;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The only way Connect makes outbound HTTP calls. SSRF defences:
 * <ul>
 *   <li>https only (http only when {@code allow-http}), no userinfo, standard ports only;</li>
 *   <li>every resolved address must be public — loopback, link-local (incl. cloud metadata 169.254.169.254),
 *       site-local, CGNAT, unique-local, multicast and wildcard addresses are refused
 *       (unless {@code allow-private-network}, dev/test only);</li>
 *   <li>redirects are never followed; connect/request timeouts and a response size cap always apply;</li>
 *   <li>hop-by-hop / security-sensitive request headers cannot be set by workflow configuration.</li>
 * </ul>
 * Residual risk (documented): DNS can change between the check and the connection (rebinding);
 * the egress security group is the second line of defence in AWS.
 */
@Component
public class OutboundHttp {
    private static final Set<String> FORBIDDEN_HEADERS = Set.of("host", "connection", "content-length", "transfer-encoding", "upgrade",
            "expect", "te", "trailer", "proxy-authorization", "proxy-connection", "keep-alive", "cookie");
    private static final Set<Integer> PUBLIC_PORTS = Set.of(-1, 80, 443, 8080, 8443);

    public record Request(String method, String url, Map<String, String> headers, String body) {}

    /** {@code outcome} ∈ SUCCESS | HTTP_ERROR | TIMEOUT | NETWORK_ERROR | BLOCKED. */
    public record Result(String outcome, Integer status, String body, long durationMs, int bytes, String error) {
        public boolean ok() { return "SUCCESS".equals(outcome); }
        /** Worth retrying: network failures, timeouts, 429 and 5xx. Never retried: BLOCKED, 4xx. */
        public boolean retryable() {
            return "TIMEOUT".equals(outcome) || "NETWORK_ERROR".equals(outcome)
                    || ("HTTP_ERROR".equals(outcome) && status != null && (status == 429 || status >= 500));
        }
    }

    public static class BlockedException extends Exception {
        public BlockedException(String m) { super(m); }
    }

    private final ConnectProperties props;
    private final HttpClient client;

    public OutboundHttp(ConnectProperties props) {
        this.props = props;
        this.client = HttpClient.newBuilder()
                .followRedirects(HttpClient.Redirect.NEVER)
                .connectTimeout(props.http().connectTimeout())
                .proxy(ProxySelector.of(null)) // never route tenant traffic through an environment proxy
                .build();
    }

    /** Validates scheme, host and resolved addresses. Throws with a user-safe reason. */
    public URI validate(String url) throws BlockedException {
        URI uri;
        try {
            uri = new URI(url);
        } catch (URISyntaxException e) {
            throw new BlockedException("The URL is not valid.");
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("https") && !(scheme.equals("http") && props.allowHttp()))
            throw new BlockedException("Only https:// URLs are allowed.");
        if (uri.getRawUserInfo() != null) throw new BlockedException("Credentials in URLs are not allowed.");
        String host = uri.getHost();
        if (host == null || host.isBlank()) throw new BlockedException("The URL has no host.");
        if (!props.allowPrivateNetwork() && !PUBLIC_PORTS.contains(uri.getPort()))
            throw new BlockedException("Only standard HTTP(S) ports are allowed.");
        if (!props.allowPrivateNetwork()) {
            String h = host.toLowerCase(Locale.ROOT);
            if (h.equals("localhost") || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local"))
                throw new BlockedException("Internal hosts are not allowed.");
            InetAddress[] all;
            try {
                all = InetAddress.getAllByName(host);
            } catch (UnknownHostException e) {
                throw new BlockedException("The host could not be resolved.");
            }
            for (InetAddress a : all) if (isPrivate(a)) throw new BlockedException("The host resolves to a private or reserved address.");
        }
        return uri;
    }

    static boolean isPrivate(InetAddress a) {
        if (a.isLoopbackAddress() || a.isAnyLocalAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress())
            return true;
        byte[] b = a.getAddress();
        if (b.length == 4) {
            int b0 = b[0] & 0xff, b1 = b[1] & 0xff;
            if (b0 == 0 || b0 == 127) return true;
            if (b0 == 100 && b1 >= 64 && b1 <= 127) return true;          // CGNAT 100.64/10
            if (b0 == 192 && b1 == 0 && (b[2] & 0xff) == 0) return true;   // 192.0.0.0/24
            if (b0 == 198 && (b1 == 18 || b1 == 19)) return true;           // benchmarking
            if (b0 >= 224) return true;                                     // multicast + reserved
        } else if (b.length == 16) {
            if ((b[0] & 0xfe) == 0xfc) return true;                         // fc00::/7 unique local
            boolean v4mapped = true;
            for (int i = 0; i < 10; i++) if (b[i] != 0) { v4mapped = false; break; }
            if (v4mapped && (b[10] & 0xff) == 0xff && (b[11] & 0xff) == 0xff) {
                try {
                    return isPrivate(InetAddress.getByAddress(new byte[]{b[12], b[13], b[14], b[15]}));
                } catch (UnknownHostException e) {
                    return true;
                }
            }
        }
        return false;
    }

    public Result send(Request req) {
        long start = System.nanoTime();
        URI uri;
        try {
            uri = validate(req.url());
        } catch (BlockedException e) {
            return new Result("BLOCKED", null, null, 0, 0, e.getMessage());
        }
        try {
            HttpRequest.Builder b = HttpRequest.newBuilder(uri).timeout(props.http().requestTimeout());
            if (req.headers() != null) req.headers().forEach((k, v) -> {
                if (k != null && v != null && !FORBIDDEN_HEADERS.contains(k.toLowerCase(Locale.ROOT)) && k.matches("[A-Za-z0-9-]{1,64}"))
                    b.header(k, v.replaceAll("[\\r\\n]", " "));
            });
            String method = req.method() == null ? "GET" : req.method().toUpperCase(Locale.ROOT);
            HttpRequest.BodyPublisher body = req.body() == null ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofString(req.body(), StandardCharsets.UTF_8);
            b.method(method, body);
            if (req.body() != null && (req.headers() == null || req.headers().keySet().stream().noneMatch(k -> k.equalsIgnoreCase("content-type"))))
                b.header("Content-Type", "application/json");
            b.header("User-Agent", "ExiWave-Connect/1.0");
            HttpResponse<InputStream> res = client.send(b.build(), HttpResponse.BodyHandlers.ofInputStream());
            byte[] bytes;
            try (InputStream in = res.body()) {
                bytes = in.readNBytes(props.http().maxResponseBytes() + 1);
            }
            long ms = (System.nanoTime() - start) / 1_000_000;
            if (bytes.length > props.http().maxResponseBytes())
                return new Result("HTTP_ERROR", res.statusCode(), null, ms, bytes.length, "Response exceeded " + props.http().maxResponseBytes() + " bytes.");
            String text = new String(bytes, StandardCharsets.UTF_8);
            int code = res.statusCode();
            if (code >= 200 && code < 300) return new Result("SUCCESS", code, text, ms, bytes.length, null);
            return new Result("HTTP_ERROR", code, text, ms, bytes.length, "Remote system answered HTTP " + code + ".");
        } catch (HttpTimeoutException e) {
            return new Result("TIMEOUT", null, null, (System.nanoTime() - start) / 1_000_000, 0, "The remote system did not respond in time.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return new Result("NETWORK_ERROR", null, null, (System.nanoTime() - start) / 1_000_000, 0, "Interrupted.");
        } catch (IOException | IllegalArgumentException e) {
            return new Result("NETWORK_ERROR", null, null, (System.nanoTime() - start) / 1_000_000, 0,
                    "Could not reach the remote system (" + e.getClass().getSimpleName() + ").");
        }
    }

    /** Duration helper for callers that want to log. */
    public Duration requestTimeout() { return props.http().requestTimeout(); }
}
