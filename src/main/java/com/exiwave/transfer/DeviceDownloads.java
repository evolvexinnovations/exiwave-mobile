package com.exiwave.transfer;

import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Per-device download bookkeeping for direct-message attachments (see V25). */
public interface DeviceDownloads {
    void record(UUID transferId, UUID deviceId, Instant at);

    /** True when every active device of {@code userId} has fetched (or completed) the transfer. */
    boolean allDevicesHave(UUID transferId, UUID userId);

    /** Tests / old wiring: behave as before (one device is all devices). */
    DeviceDownloads SINGLE_DEVICE = new DeviceDownloads() {
        public void record(UUID transferId, UUID deviceId, Instant at) {}
        public boolean allDevicesHave(UUID transferId, UUID userId) { return true; }
    };

    @Component
    class Jdbc implements DeviceDownloads {
        private final JdbcTemplate jdbc;
        private final DeviceRepository devices;
        public Jdbc(JdbcTemplate jdbc, DeviceRepository devices) { this.jdbc = jdbc; this.devices = devices; }

        @Override
        public void record(UUID transferId, UUID deviceId, Instant at) {
            if (deviceId == null) return;
            jdbc.update("INSERT INTO transfer_download (transfer_id, device_id, downloaded_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                    transferId, deviceId, Timestamp.from(at));
        }

        @Override
        public boolean allDevicesHave(UUID transferId, UUID userId) {
            List<Device> active = devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(userId);
            if (active.isEmpty()) return true;
            Set<UUID> have = new HashSet<>(jdbc.queryForList("SELECT device_id FROM transfer_download WHERE transfer_id = ?", UUID.class, transferId));
            return active.stream().allMatch(d -> have.contains(d.getId()));
        }
    }
}
