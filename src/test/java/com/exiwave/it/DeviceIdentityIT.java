package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 2 Dec: each phone records its Android ID, model and OS (no IMEI on Android 10+); shown in Devices & Sessions. */
class DeviceIdentityIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    @Test
    void phoneRecordsItsIdentityAndSeesItInTheDeviceList() throws Exception {
        Session me = signUp();
        JsonNode v = data(putJson("/api/v1/devices/me/identity", me, Map.of("hardwareId", "a1b2c3d4e5f60718", "model", "V2250", "manufacturer", "vivo",
                "osVersion", "Android 15", "appVersion", "1.1.0")).andExpect(status(200)).andReturn());
        assertThat(v.get("model").asText()).isEqualTo("V2250");
        assertThat(v.get("hardwareId").asText()).isEqualTo("a1b2c3d4e5f60718");
        JsonNode list = data(getAs("/api/v1/devices", me).andExpect(status(200)).andReturn());
        JsonNode cur = null;
        for (JsonNode d : list) if (d.get("current").asBoolean()) cur = d;
        assertThat(cur).isNotNull();
        assertThat(cur.get("manufacturer").asText()).isEqualTo("vivo");
        assertThat(cur.get("osVersion").asText()).isEqualTo("Android 15");
        assertThat(jdbc.queryForObject("select model from device where id = ?", String.class, java.util.UUID.fromString(cur.get("id").asText()))).isEqualTo("V2250");
        // Too-long values are rejected, not truncated silently.
        Map<String, Object> bad = new HashMap<>(Map.of("model", "x".repeat(65)));
        putJson("/api/v1/devices/me/identity", me, bad).andExpect(status(400));
    }
}
