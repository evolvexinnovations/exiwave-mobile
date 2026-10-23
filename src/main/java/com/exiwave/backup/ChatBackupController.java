package com.exiwave.backup;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/backups/me")
@Tag(name = "Chat backups", description = "Encrypted chat backup storage (opaque bytes, owner-only)")
public class ChatBackupController {
    private static final String NO_STORE = "no-store, private";

    private final ChatBackupService backups;

    public ChatBackupController(ChatBackupService backups) {
        this.backups = backups;
    }

    @GetMapping("/info")
    public ApiResponse<ChatBackupService.BackupInfo> info(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(backups.info(me));
    }

    /** Raw body upload (application/octet-stream) of the encrypted manifest, size-capped before buffering. */
    @PutMapping(consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    public ApiResponse<ChatBackupService.BackupInfo> putManifest(@AuthenticationPrincipal AuthenticatedUser me, HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > ChatBackupService.MAX_MANIFEST_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The backup exceeds the size limit.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) ChatBackupService.MAX_MANIFEST_BYTES + 1);
            if (data.length > ChatBackupService.MAX_MANIFEST_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The backup exceeds the size limit.");
            return ApiResponse.ok(backups.putManifest(me, req.getContentType(), data));
        }
    }

    @GetMapping
    public ResponseEntity<byte[]> getManifest(@AuthenticationPrincipal AuthenticatedUser me) {
        ChatBackupService.Blob blob = backups.getManifest(me);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(blob.contentType()))
                .contentLength(blob.data().length)
                .header(HttpHeaders.CACHE_CONTROL, NO_STORE)
                .header("X-Content-Type-Options", "nosniff")
                .body(blob.data());
    }

    @DeleteMapping
    public ApiResponse<Void> deleteAll(@AuthenticationPrincipal AuthenticatedUser me) {
        backups.deleteAll(me);
        return ApiResponse.ok();
    }

    @GetMapping("/media")
    public ApiResponse<List<String>> listMedia(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(backups.listMediaIds(me));
    }

    /** Raw body upload (application/octet-stream) of one encrypted media object, size-capped before buffering. */
    @PutMapping(value = "/media/{mediaId}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    public ApiResponse<Map<String, Object>> putMedia(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String mediaId, HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > ChatBackupService.MAX_MEDIA_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The media object exceeds the size limit.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) ChatBackupService.MAX_MEDIA_BYTES + 1);
            if (data.length > ChatBackupService.MAX_MEDIA_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The media object exceeds the size limit.");
            return ApiResponse.ok(backups.putMedia(me, mediaId, data));
        }
    }

    @GetMapping("/media/{mediaId}")
    public ResponseEntity<byte[]> getMedia(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String mediaId) {
        byte[] data = backups.getMedia(me, mediaId);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .contentLength(data.length)
                .header(HttpHeaders.CACHE_CONTROL, NO_STORE)
                .header("X-Content-Type-Options", "nosniff")
                .body(data);
    }

    @DeleteMapping("/media/{mediaId}")
    public ApiResponse<Void> deleteMedia(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String mediaId) {
        backups.deleteMedia(me, mediaId);
        return ApiResponse.ok();
    }
}
