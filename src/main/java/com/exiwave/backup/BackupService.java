package com.exiwave.backup;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.security.AuthenticatedUser;
import jakarta.validation.constraints.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Backup coordination only. The client encrypts the backup with a user-held key, writes it to a
 * user-chosen destination, and registers a manifest here (version, size, checksum, destination) so a
 * new device can verify integrity and detect duplicates during restore. No key and no content are
 * ever uploaded. Supported format versions are enumerated so restore validation is explicit.
 */
@Service
public class BackupService implements AccountDataEraser, AccountDataExporter {
    public static final List<Integer> SUPPORTED_FORMAT_VERSIONS = List.of(1);
    private static final int MAX_MANIFESTS = 50;

    private final BackupManifestRepository manifests;
    private final Clock clock;

    public BackupService(BackupManifestRepository manifests, Clock clock) {
        this.manifests = manifests;
        this.clock = clock;
    }

    public record RegisterManifest(@Min(1) int formatVersion, @Min(1) long sizeBytes, @NotBlank @Pattern(regexp = "[0-9a-fA-F]{64}") String checksumSha256,
                                   @NotNull @Pattern(regexp = "DEVICE|GOOGLE_DRIVE|EMAIL|OTHER") String destination) {}
    public record ManifestView(UUID id, UUID deviceId, int formatVersion, long sizeBytes, String checksumSha256, String destination, Instant createdAt, boolean restorable) {}
    public record RestoreCheck(boolean restorable, String reason, List<Integer> supportedFormatVersions) {}

    @Transactional
    public ManifestView register(AuthenticatedUser me, RegisterManifest req) {
        if (!SUPPORTED_FORMAT_VERSIONS.contains(req.formatVersion())) throw ApiException.badRequest("Unsupported backup format version.");
        if (manifests.countByUserId(me.userId()) >= MAX_MANIFESTS) {
            manifests.findByUserIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(0, MAX_MANIFESTS)).getContent().stream()
                    .skip(MAX_MANIFESTS - 1).forEach(manifests::delete);
        }
        return view(manifests.save(new BackupManifest(me.userId(), me.deviceId(), req.formatVersion(), req.sizeBytes(), req.checksumSha256().toLowerCase(), req.destination(), clock.instant())));
    }

    @Transactional(readOnly = true)
    public PageResponse<ManifestView> list(AuthenticatedUser me, int page, int size) {
        return PageResponse.from(manifests.findByUserIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(page, Math.min(size, 50))), BackupService::view);
    }

    /** Restore validation: is a file with this checksum/version one we know about and can read? */
    @Transactional(readOnly = true)
    public RestoreCheck check(AuthenticatedUser me, int formatVersion, String checksumSha256) {
        if (!SUPPORTED_FORMAT_VERSIONS.contains(formatVersion)) return new RestoreCheck(false, "UNSUPPORTED_VERSION", SUPPORTED_FORMAT_VERSIONS);
        boolean known = manifests.findByUserIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(0, MAX_MANIFESTS)).getContent().stream()
                .anyMatch(m -> m.getChecksum().equalsIgnoreCase(checksumSha256));
        return new RestoreCheck(true, known ? "KNOWN" : "UNREGISTERED", SUPPORTED_FORMAT_VERSIONS);
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID id) {
        manifests.findByIdAndUserId(id, me.userId()).ifPresent(manifests::delete);
    }

    private static ManifestView view(BackupManifest m) {
        return new ManifestView(m.getId(), m.getDeviceId(), m.getFormatVersion(), m.getSizeBytes(), m.getChecksum(), m.getDestination(), m.getCreatedAt(),
                SUPPORTED_FORMAT_VERSIONS.contains(m.getFormatVersion()));
    }

    @Override public String domain() { return "backup"; }
    @Override public void eraseUserData(UUID userId) { manifests.deleteByUserId(userId); }
    @Override public Object exportUserData(UUID userId) {
        return Map.of("backupManifests", manifests.findByUserIdOrderByCreatedAtDesc(userId, PageRequest.of(0, MAX_MANIFESTS)).getContent().stream().map(BackupService::view).toList());
    }
}
