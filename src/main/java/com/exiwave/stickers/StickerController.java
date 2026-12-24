package com.exiwave.stickers;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.io.InputStream;
import java.util.Map;

/** 24 Dec (tester rows 35–38): My Stickers, shared across my devices. Owner-only. */
@RestController
@RequestMapping("/api/v1/stickers/mine")
@Tag(name = "Stickers")
public class StickerController {
    private final StickerService stickers;

    public StickerController(StickerService stickers) { this.stickers = stickers; }

    @GetMapping
    @Operation(summary = "My Stickers: favourites and stickers I made (newest first)")
    public ApiResponse<StickerService.StickerList> list(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(stickers.list(me)); }

    @PutMapping("/{key}")
    @Operation(summary = "Save an emoji sticker or a GIF to My Stickers (or change its flags)")
    public ApiResponse<StickerService.StickerView> put(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String key, @RequestBody StickerService.PutRequest body) {
        return ApiResponse.ok(stickers.put(me, key, body));
    }

    @PutMapping("/{key}/image")
    @Operation(summary = "Save a picture sticker (raw bytes; ?mime=image/webp). The key is the hash of the bytes, like the phone's.")
    public ApiResponse<StickerService.StickerView> putImage(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String key,
                                                             @RequestParam(required = false) String mime, @RequestParam(required = false) Integer width,
                                                             @RequestParam(required = false) Integer height, @RequestParam(required = false) Boolean favourite,
                                                             @RequestParam(required = false) Boolean createdByMe, HttpServletRequest req) throws IOException {
        int cap = StickerService.MAX_IMAGE_BYTES;
        if (req.getContentLengthLong() > cap) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Stickers must be under 512 KB.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes(cap + 1);
            if (data.length > cap) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Stickers must be under 512 KB.");
            String type = mime != null ? mime : req.getContentType();
            return ApiResponse.ok(stickers.putImage(me, key, type, data, width, height, favourite, createdByMe));
        }
    }

    @PatchMapping("/{key}")
    @Operation(summary = "Add to / remove from Favourites")
    public ApiResponse<StickerService.StickerView> favourite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String key, @RequestBody Map<String, Boolean> body) {
        Boolean f = body == null ? null : body.get("favourite");
        if (f == null) throw ApiException.badRequest("Say favourite: true or false.");
        return ApiResponse.ok(stickers.setFavourite(me, key, f));
    }

    @DeleteMapping("/{key}")
    @Operation(summary = "Delete from My Stickers")
    public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String key) { stickers.delete(me, key); return ApiResponse.ok(); }

    @GetMapping("/{key}/image")
    @Operation(summary = "The picture of one of my picture stickers")
    public ResponseEntity<byte[]> image(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String key) {
        StickerService.Image img = stickers.image(me, key);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(img.mime())).cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(30)).cachePrivate()).body(img.data());
    }
}
