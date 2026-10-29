package com.exiwave.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.Map;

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
}
