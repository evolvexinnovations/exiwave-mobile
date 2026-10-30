package com.exiwave.gifs;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/gifs")
@Tag(name = "GIFs", description = "GIF and sticker search (proxied, so no key ships in the apps)")
public class GifController {
    private final GifService gifs;

    public GifController(GifService gifs) { this.gifs = gifs; }

    @GetMapping("/search")
    public ApiResponse<GifService.Result> search(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "") String q,
                                                 @RequestParam(defaultValue = "24") int limit) {
        return ApiResponse.ok(gifs.search(me, GifService.Kind.GIFS, q, limit));
    }

    @GetMapping("/trending")
    public ApiResponse<GifService.Result> trending(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "24") int limit) {
        return ApiResponse.ok(gifs.trending(me, GifService.Kind.GIFS, limit));
    }

    @GetMapping("/stickers/search")
    public ApiResponse<GifService.Result> stickerSearch(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "") String q,
                                                        @RequestParam(defaultValue = "24") int limit) {
        return ApiResponse.ok(gifs.search(me, GifService.Kind.STICKERS, q, limit));
    }

    @GetMapping("/stickers/trending")
    public ApiResponse<GifService.Result> stickerTrending(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "24") int limit) {
        return ApiResponse.ok(gifs.trending(me, GifService.Kind.STICKERS, limit));
    }
}
