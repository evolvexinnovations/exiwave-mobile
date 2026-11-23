package com.exiwave.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 23 Nov (rows 60/61): the in-chat player gets several results — related songs and the fallback for blocked embeds. */
class MediaSearchListsTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void parsesSeveralVideosSkippingJunkAndCapped() throws Exception {
        StringBuilder items = new StringBuilder("{\"id\":{\"videoId\":\"bad id\"}}");
        for (int i = 0; i < 12; i++) items.append(",{\"id\":{\"videoId\":\"vid00000").append(String.format("%03d", i)).append("\"},\"snippet\":{\"title\":\"T").append(i).append("\",\"channelTitle\":\"C\"}}");
        List<MediaSearch.Video> all = MediaSearch.parseYoutubeAll(mapper.readTree("{\"items\":[" + items + "]}"));
        assertThat(all).hasSize(MediaSearch.MAX_RESULTS);
        assertThat(all.get(0).id()).isEqualTo("vid00000000");
        assertThat(all.get(0).title()).isEqualTo("T0");
        assertThat(MediaSearch.parseYoutube(mapper.readTree("{\"items\":[" + items + "]}"))).hasValueSatisfying(v -> assertThat(v.id()).isEqualTo("vid00000000"));
    }

    @Test
    void spotifyDataCarriesTheTrackList() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/token", ex -> {
            byte[] out = "{\"access_token\":\"tok\",\"expires_in\":3600}".getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, out.length); ex.getResponseBody().write(out); ex.close();
        });
        server.createContext("/search", ex -> {
            assertThat(ex.getRequestURI().getQuery()).contains("limit=" + MediaSearch.MAX_RESULTS);
            byte[] out = ("{\"tracks\":{\"items\":[{\"id\":\"3n3Ppam7vgaVa1iaRUc9Lp\",\"name\":\"One\",\"artists\":[{\"name\":\"A\"}]},"
                    + "{\"id\":\"../x\"},{\"id\":\"4uLU6hMCjMI75M1A2tKUQC\",\"name\":\"Two\",\"artists\":[{\"name\":\"B\"},{\"name\":\"C\"}]}]}}").getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, out.length); ex.getResponseBody().write(out); ex.close();
        });
        server.start();
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            MediaSearch m = new MediaSearch("", "id", "secret", mapper, URI.create(base + "/token"), URI.create(base + "/search"));
            Map<String, Object> d = m.data("spotify", "orange movie songs");
            assertThat(d).containsEntry("trackId", "3n3Ppam7vgaVa1iaRUc9Lp");
            @SuppressWarnings("unchecked") List<Map<String, Object>> tracks = (List<Map<String, Object>>) d.get("tracks");
            assertThat(tracks).hasSize(2);
            assertThat(tracks.get(1)).containsEntry("trackId", "4uLU6hMCjMI75M1A2tKUQC").containsEntry("artist", "B, C");
        } finally { server.stop(0); }
    }

    @Test
    void withoutKeysThereIsNoList() {
        assertThat(MediaSearch.disabled().data("youtube", "orange songs")).doesNotContainKey("videos");
        assertThat(MediaSearch.disabled().data("spotify", "orange songs")).doesNotContainKey("tracks");
    }
}
