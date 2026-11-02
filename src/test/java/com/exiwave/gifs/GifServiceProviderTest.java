package com.exiwave.gifs;

import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

/** GIF search against a local stand-in for the provider: query building, limits, caching and failure handling. */
class GifServiceProviderTest {
    private static final String ONE = """
            {"data":[{"id":"g1","title":"Wave","images":{"original":{"url":"https://g/1.gif","mp4":"https://g/1.mp4","width":10,"height":"20"},
              "fixed_width":{"url":"https://g/1_200.gif","size":12},"preview_gif":{"url":"https://g/1_p.gif"}}}]}""";

    private HttpServer server;
    private final List<String> queries = new CopyOnWriteArrayList<>();
    private volatile int status = 200;
    private volatile String body = ONE;
    private final RateLimiter rateLimiter = mock(RateLimiter.class);
    private final AuthenticatedUser me = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());

    static final class MutableClock extends Clock {
        Instant now = Instant.parse("2026-11-02T10:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }
    private final MutableClock clock = new MutableClock();

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            queries.add(ex.getRequestURI().getPath() + "?" + URLDecoder.decode(ex.getRequestURI().getRawQuery(), StandardCharsets.UTF_8));
            byte[] b = body.getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(status, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        server.start();
    }

    @AfterEach
    void stop() { try { server.stop(0); } catch (RuntimeException ignored) { // already stopped by the test
        } }

    private GifService service(String key, String rating, boolean trailingSlash) {
        String base = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1" + (trailingSlash ? "/" : "");
        return new GifService(key, rating, base, new ObjectMapper(), rateLimiter, clock);
    }

    @Test
    void withoutKey_everythingIsUnavailable_andNothingIsCalled() {
        for (String key : new String[]{null, "", "   "}) {
            GifService s = service(key, null, true);
            assertThat(s.enabled()).isFalse();
            assertThat(s.search(me, GifService.Kind.GIFS, "cat", 5)).isEqualTo(new GifService.Result(false, List.of()));
            assertThat(s.trending(me, GifService.Kind.STICKERS, 5).available()).isFalse();
        }
        assertThat(queries).isEmpty();
        verifyNoInteractions(rateLimiter);
    }

    @Test
    void search_buildsTheProviderQuery_andParses() {
        GifService s = service(" k3y ", "  ", false);
        assertThat(s.enabled()).isTrue();
        var r = s.search(me, GifService.Kind.GIFS, "  happy dance ", 7);
        assertThat(r.available()).isTrue();
        assertThat(r.items()).hasSize(1);
        var item = r.items().get(0);
        assertThat(item.url()).isEqualTo("https://g/1.mp4");
        assertThat(item.previewUrl()).isEqualTo("https://g/1_p.gif");
        assertThat(item.width()).isEqualTo(10);
        assertThat(item.height()).isEqualTo(20);
        assertThat(item.gifBytes()).isEqualTo(12L);
        assertThat(queries).containsExactly("/v1/gifs/search?api_key=k3y&limit=7&rating=pg-13&bundle=messaging_non_clips&q=happy dance");
        verify(rateLimiter).check("gifs:search:" + me.userId(), 120, Duration.ofMinutes(1));

        s.search(me, GifService.Kind.STICKERS, "x".repeat(150), 0);
        assertThat(queries.get(1)).startsWith("/v1/stickers/search?").contains("limit=24").contains("rating=pg-13").endsWith("&q=" + "x".repeat(100));
        s.search(me, GifService.Kind.GIFS, "y", 500);
        assertThat(queries.get(2)).contains("limit=50");
        s.search(me, GifService.Kind.GIFS, "y", -3);
        assertThat(queries.get(3)).contains("limit=24");
        s.search(me, GifService.Kind.GIFS, "y", 1);
        assertThat(queries.get(4)).contains("limit=1&");
    }

    @Test
    void emptyQuery_isAvailableButEmpty_withoutCallingTheProvider() {
        GifService s = service("k", "g", true);
        assertThat(s.search(me, GifService.Kind.GIFS, "   ", 5)).isEqualTo(new GifService.Result(true, List.of()));
        assertThat(s.search(me, GifService.Kind.GIFS, null, 5)).isEqualTo(new GifService.Result(true, List.of()));
        assertThat(queries).isEmpty();
        verify(rateLimiter, times(2)).check(anyString(), anyInt(), any());
    }

    @Test
    void trending_isCachedPerKindAndLimit_forFiveMinutes() {
        GifService s = service("k", "g", true);
        var first = s.trending(me, GifService.Kind.GIFS, 6);
        assertThat(first.available()).isTrue();
        assertThat(queries).containsExactly("/v1/gifs/trending?api_key=k&limit=6&rating=g&bundle=messaging_non_clips");
        verify(rateLimiter).check("gifs:trending:" + me.userId(), 120, Duration.ofMinutes(1));

        assertThat(s.trending(me, GifService.Kind.GIFS, 6)).isEqualTo(first);
        assertThat(queries).hasSize(1);
        s.trending(me, GifService.Kind.GIFS, 7);
        s.trending(me, GifService.Kind.STICKERS, 6);
        assertThat(queries).hasSize(3);

        clock.now = clock.now.plus(Duration.ofMinutes(5)).minusSeconds(1);
        s.trending(me, GifService.Kind.GIFS, 6);
        assertThat(queries).hasSize(3);
        clock.now = clock.now.plusSeconds(1);
        s.trending(me, GifService.Kind.GIFS, 6);
        assertThat(queries).hasSize(4);
    }

    @Test
    void providerErrors_areUnavailable_andNotCached() {
        GifService s = service("k", "g", true);
        status = 500;
        assertThat(s.trending(me, GifService.Kind.GIFS, 6).available()).isFalse();
        assertThat(s.search(me, GifService.Kind.GIFS, "cat", 6).available()).isFalse();
        status = 200;
        body = "not json";
        assertThat(s.search(me, GifService.Kind.GIFS, "cat", 6).available()).isFalse();
        body = ONE;
        assertThat(s.trending(me, GifService.Kind.GIFS, 6).available()).isTrue();   // the failure was not cached
        assertThat(queries).hasSize(4);
        server.stop(0);
        assertThat(s.search(me, GifService.Kind.GIFS, "cat", 6).available()).isFalse();
    }

    @Test
    void parse_fallbacks() throws Exception {
        var mapper = new ObjectMapper();
        var items = GifService.parse(mapper.readTree("""
                {"data":[
                  {"id":"a","images":{"original_mp4":{"mp4":"https://g/a.mp4"},"original":{"url":"https://g/a.gif"},
                     "fixed_width":{"url":"https://g/a_fw.gif","size":"abc"}}},
                  {"id":"b","images":{"original":{"url":"https://g/b.gif","webp":" "},"fixed_width_small":{"url":"https://g/b_s.gif"}}},
                  {"id":"c","images":{"original":{"url":"https://g/c.gif"},"fixed_width":{"url":"https://g/c_fw.gif","size":3145728}}},
                  {"id":"d","images":{"original":{"url":"https://g/d.gif"},"fixed_width":{"url":"https://g/d_fw.gif","size":3145729}}},
                  {"id":" ","images":{"original":{"url":"https://g/e.gif"}}}
                ]}"""), GifService.Kind.GIFS);
        assertThat(items).extracting(GifService.Item::id).containsExactly("a", "b", "c");
        assertThat(items.get(0).url()).isEqualTo("https://g/a.mp4");
        assertThat(items.get(0).previewUrl()).isEqualTo("https://g/a_fw.gif");
        assertThat(items.get(0).gifBytes()).isNull();
        assertThat(items.get(0).gifMime()).isEqualTo("image/gif");
        assertThat(items.get(1).previewUrl()).isEqualTo("https://g/b_s.gif");
        assertThat(items.get(1).gifUrl()).isNull();
        assertThat(items.get(1).gifMime()).isNull();
        assertThat(items.get(1).width()).isZero();
        assertThat(items.get(1).title()).isEmpty();
        assertThat(items.get(2).gifBytes()).isEqualTo(3L * 1024 * 1024);
        var stickers = GifService.parse(mapper.readTree("""
                {"data":[{"id":"s","images":{"original":{"url":"https://g/s.gif"}}}]}"""), GifService.Kind.STICKERS);
        assertThat(stickers.get(0).url()).isEqualTo("https://g/s.gif");
        assertThat(stickers.get(0).previewUrl()).isEqualTo("https://g/s.gif");
        assertThat(GifService.parse(mapper.readTree("{}"), GifService.Kind.GIFS)).isEmpty();
    }
}
