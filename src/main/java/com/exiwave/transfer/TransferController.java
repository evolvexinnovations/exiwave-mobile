package com.exiwave.transfer;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/transfers")
@Tag(name = "Transfers", description = "Temporary attachment relay (bounded size and lifetime)")
public class TransferController {
    private final TransferService transfers;
    private final long maxBytes;

    public TransferController(TransferService transfers, com.exiwave.common.config.ExiWaveProperties props) {
        this.transfers = transfers;
        this.maxBytes = props.transfer().maxBytes();
    }

    @PostMapping
    public ApiResponse<TransferService.TransferView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody TransferService.CreateTransfer req) {
        return ApiResponse.ok(transfers.create(me, req));
    }

    /** Raw body upload (application/octet-stream), size-capped before buffering. */
    @PutMapping(value = "/{id}/content", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    public ApiResponse<TransferService.TransferView> upload(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > maxBytes) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The upload exceeds the relay limit.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) maxBytes + 1);
            if (data.length > maxBytes) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The upload exceeds the relay limit.");
            return ApiResponse.ok(transfers.upload(me, id, data));
        }
    }

    @GetMapping("/{id}")
    public ApiResponse<TransferService.TransferView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(transfers.get(me, id));
    }

    @GetMapping("/{id}/content")
    public ResponseEntity<byte[]> download(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        TransferService.Downloaded d = transfers.download(me, id);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(d.fileName(), java.nio.charset.StandardCharsets.UTF_8).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .body(d.data());
    }

    @PostMapping("/{id}/complete")
    public ApiResponse<TransferService.TransferView> complete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(transfers.complete(me, id));
    }
}
