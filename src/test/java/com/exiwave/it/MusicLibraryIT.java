package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 15 Dec (tester TC8): the in-app royalty-free song library — super admin adds, everyone browses / searches. */
class MusicLibraryIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    private Map<String, Object> track(String title, String artist, String category, String key) {
        Map<String, Object> m = new HashMap<>();
        m.put("title", title); m.put("artist", artist); m.put("category", category); m.put("durationMs", 125_000);
        m.put("audioKey", "official/music/tracks/" + key + ".mp3"); m.put("licence", "CC BY 4.0"); m.put("attribution", artist + " (CC BY 4.0)");
        return m;
    }

    @Test
    void superAdminAdds_usersBrowseSearchAndFilter_hiddenTracksDisappear() throws Exception {
        Session user = signUp(), sup = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));

        // Only the super admin manages the library; keys must be song-library uploads.
        postJson("/api/v1/admin/app/music", user, track("Sunrise", "Asha", "Happy", "a")).andExpect(status(403));
        Map<String, Object> bad = track("X", "Y", "Z", "a"); bad.put("audioKey", "official/announcements/x.mp4");
        postJson("/api/v1/admin/app/music", sup, bad).andExpect(status(400));
        Map<String, Object> noLicence = track("X", "Y", "Z", "a"); noLicence.remove("licence");
        postJson("/api/v1/admin/app/music", sup, noLicence).andExpect(status(400));

        String sunrise = data(postJson("/api/v1/admin/app/music", sup, track("Sunrise Walk", "Asha", "Happy", "a")).andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/admin/app/music", sup, track("Monsoon Lofi", "Ravi Beats", "Lofi", "b")).andExpect(status(200));
        postJson("/api/v1/admin/app/music", sup, track("Festival Dhol", "Ravi Beats", "Festive", "c")).andExpect(status(200));

        JsonNode lib = data(getAs("/api/v1/music", user).andExpect(status(200)).andReturn());
        assertThat(lib.get("tracks")).hasSize(3);
        assertThat(lib.get("categories")).hasSize(3);
        JsonNode first = lib.get("tracks").get(0);
        assertThat(first.get("audioUrl").asText()).endsWith(".mp3");
        assertThat(first.get("durationMs").asInt()).isEqualTo(125_000);
        assertThat(first.get("attribution").asText()).contains("CC BY");

        assertThat(data(getAs("/api/v1/music?q=ravi", user).andReturn()).get("tracks")).hasSize(2);
        assertThat(data(getAs("/api/v1/music?q=SUNRISE", user).andReturn()).get("tracks")).hasSize(1);
        assertThat(data(getAs("/api/v1/music?category=Lofi", user).andReturn()).get("tracks")).hasSize(1);
        assertThat(data(getAs("/api/v1/music?q=%25", user).andReturn()).get("tracks")).isEmpty();

        postJson("/api/v1/music/" + sunrise + "/used", user).andExpect(status(200));
        putJson("/api/v1/admin/app/music/" + sunrise + "/active", user, Map.of("active", false)).andExpect(status(403));
        putJson("/api/v1/admin/app/music/" + sunrise + "/active", sup, Map.of("active", false)).andExpect(status(200));
        assertThat(data(getAs("/api/v1/music", user).andReturn()).get("tracks")).hasSize(2);
        assertThat(data(getAs("/api/v1/admin/app/music", sup).andReturn())).hasSize(3);
        getAs("/api/v1/admin/app/music", user).andExpect(status(403));
    }
}
