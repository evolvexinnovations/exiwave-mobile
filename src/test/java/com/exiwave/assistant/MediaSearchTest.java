package com.exiwave.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import com.sun.net.httpserver.HttpServer;

import static org.assertj.core.api.Assertions.assertThat;

class MediaSearchTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void withoutAKeyYoutubeOpensTheSearchInsideTheApp() {
        Map<String, Object> d = MediaSearch.disabled().data("youtube", "arijit singh songs");
        assertThat(d).containsEntry("query", "arijit singh songs").doesNotContainKey("videoId");
        assertThat(d.get("url")).isEqualTo("https://m.youtube.com/results?search_query=arijit%20singh%20songs");
    }

    @Test
    void spotifyGivesTheWebPlayerAndTheAppHandoff() {
        Map<String, Object> d = MediaSearch.disabled().data("spotify", "telugu hits");
        assertThat(d.get("url")).isEqualTo("https://open.spotify.com/search/telugu%20hits");
        assertThat(d.get("uri")).isEqualTo("spotify:search:telugu%20hits");
    }

    @Test
    void parsesTheTopVideoAndRejectsJunkIds() throws Exception {
        var ok = MediaSearch.parseYoutube(mapper.readTree("{\"items\":[{\"id\":{\"videoId\":\"OsU0CGZoV8E\"},\"snippet\":{\"title\":\"Naatu Naatu\",\"channelTitle\":\"Lahari\"}}]}"));
        assertThat(ok).hasValueSatisfying(v -> { assertThat(v.id()).isEqualTo("OsU0CGZoV8E"); assertThat(v.title()).isEqualTo("Naatu Naatu"); });
        assertThat(MediaSearch.parseYoutube(mapper.readTree("{\"items\":[{\"id\":{\"videoId\":\"bad id\\\"><script>\"}}]}"))).isEmpty();
        assertThat(MediaSearch.parseYoutube(mapper.readTree("{}"))).isEmpty();
    }

    @Test
    void queriesAreTrimmedAndBounded() {
        assertThat(MediaSearch.clean("  lo-fi \n beats ")).isEqualTo("lo-fi beats");
        assertThat(MediaSearch.clean("x".repeat(500))).hasSize(MediaSearch.MAX_QUERY);
        assertThat(MediaSearch.clean(null)).isEmpty();
    }

    @Test
    void parsesTheTopSpotifyTrackAndRejectsJunkIds() throws Exception {
        var ok = MediaSearch.parseSpotify(mapper.readTree("{\"tracks\":{\"items\":[{\"id\":\"3n3Ppam7vgaVa1iaRUc9Lp\",\"name\":\"Mr. Brightside\",\"artists\":[{\"name\":\"The Killers\"}]}]}}"));
        assertThat(ok).hasValueSatisfying(t -> { assertThat(t.id()).isEqualTo("3n3Ppam7vgaVa1iaRUc9Lp"); assertThat(t.artist()).isEqualTo("The Killers"); });
        assertThat(MediaSearch.parseSpotify(mapper.readTree("{\"tracks\":{\"items\":[{\"id\":\"../../x\"}]}}"))).isEmpty();
        assertThat(MediaSearch.parseSpotify(mapper.readTree("{}"))).isEmpty();
    }

    @Test
    void withSpotifyKeysThePlayerOpensTheTrack_tokenIsCached() throws Exception {
        AtomicInteger tokens = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/token", ex -> {
            tokens.incrementAndGet();
            byte[] out = "{\"access_token\":\"tok\",\"token_type\":\"Bearer\",\"expires_in\":3600}".getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, out.length); ex.getResponseBody().write(out); ex.close();
        });
        server.createContext("/search", ex -> {
            boolean auth = "Bearer tok".equals(ex.getRequestHeaders().getFirst("Authorization"));
            byte[] out = (auth ? "{\"tracks\":{\"items\":[{\"id\":\"3n3Ppam7vgaVa1iaRUc9Lp\",\"name\":\"Song\",\"artists\":[{\"name\":\"Artist\"}]}]}}" : "{}").getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(auth ? 200 : 401, out.length); ex.getResponseBody().write(out); ex.close();
        });
        server.start();
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            MediaSearch m = new MediaSearch("", "id", "secret", mapper, URI.create(base + "/token"), URI.create(base + "/search"));
            Map<String, Object> d = m.data("spotify", "naatu naatu");
            assertThat(d.get("url")).isEqualTo("https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp");
            assertThat(d.get("uri")).isEqualTo("spotify:track:3n3Ppam7vgaVa1iaRUc9Lp");
            assertThat(d).containsEntry("title", "Song").containsEntry("artist", "Artist");
            m.data("spotify", "another song");
            assertThat(tokens.get()).isEqualTo(1);
        } finally { server.stop(0); }
    }

    @Test
    void spotifyLookupFailingFallsBackToSearch() {
        MediaSearch m = new MediaSearch("", "id", "secret", mapper, URI.create("http://127.0.0.1:1/token"), URI.create("http://127.0.0.1:1/search"));
        assertThat(m.data("spotify", "telugu hits").get("url")).isEqualTo("https://open.spotify.com/search/telugu%20hits");
    }
}
