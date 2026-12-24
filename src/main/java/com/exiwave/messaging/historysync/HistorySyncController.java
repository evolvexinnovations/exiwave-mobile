package com.exiwave.messaging.historysync;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

import java.io.IOException;
import java.io.InputStream;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/history-sync")
@Tag(name = "History sync", description = "End-to-end encrypted chat history from your phone to a newly linked device")
public class HistorySyncController {
    private final HistorySyncService service;
    public HistorySyncController(HistorySyncService service) { this.service = service; }

    @PostMapping
    @Operation(summary = "Start handing history to another of my devices (the key is sealed to that device)")
    public ApiResponse<HistorySyncService.SyncView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody HistorySyncService.Create req) {
        return ApiResponse.ok(service.create(me, req));
    }

    @PutMapping(value = "/{id}/chunks/{idx}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    public ApiResponse<Void> put(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable int idx, HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > HistorySyncService.MAX_CHUNK_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Chunk too large.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes(HistorySyncService.MAX_CHUNK_BYTES + 1);
            service.putChunk(me, id, idx, data);
        }
        return ApiResponse.ok();
    }

    @PostMapping("/{id}/complete")
    public ApiResponse<HistorySyncService.SyncView> complete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(service.complete(me, id));
    }

    @PostMapping("/request")
    @Operation(summary = "Ask my phone to send the chat history to this device again")
    public ApiResponse<java.util.Map<String, Integer>> request(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(java.util.Map.of("asked", service.request(me)));
    }

    @GetMapping("/incoming")
    @Operation(summary = "History waiting for this device")
    public ApiResponse<List<HistorySyncService.SyncView>> incoming(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(service.incoming(me));
    }

    @GetMapping(value = "/{id}/chunks/{idx}", produces = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    public ResponseEntity<byte[]> chunk(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable int idx) {
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store").contentType(MediaType.APPLICATION_OCTET_STREAM).body(service.chunk(me, id, idx));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Imported (or cancelled): delete it from the server now")
    public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        service.delete(me, id);
        return ApiResponse.ok();
    }
}
