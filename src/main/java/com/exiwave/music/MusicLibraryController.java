package com.exiwave.music;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** 15 Dec (tester TC8): the in-app song library (app) and its management (super admin, console). */
@RestController
@Tag(name = "Music")
public class MusicLibraryController {
    private final MusicLibraryService music;
    public MusicLibraryController(MusicLibraryService music) { this.music = music; }

    public record Presign(String kind, String contentType) {}
    public record Active(boolean active) {}

    @GetMapping("/api/v1/music")
    @Operation(summary = "Royalty-free songs for statuses: categories plus tracks (optional category and search)")
    public ApiResponse<MusicLibraryService.Library> library(@AuthenticationPrincipal AuthenticatedUser me,
                                                            @RequestParam(required = false) String category, @RequestParam(required = false) String q) {
        return ApiResponse.ok(music.library(me, category, q));
    }

    @PostMapping("/api/v1/music/{id}/used")
    @Operation(summary = "A track was used in a status (popularity count only)")
    public ApiResponse<Void> used(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        music.used(me, id);
        return ApiResponse.ok();
    }

    @GetMapping("/api/v1/admin/app/music")
    @Operation(summary = "Super admin: every track in the song library, hidden ones included")
    public ApiResponse<List<MusicLibraryService.Track>> all(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(music.all(me));
    }

    @PostMapping("/api/v1/admin/app/music/presign")
    @Operation(summary = "Super admin: presigned upload for a track's audio or cover")
    public ApiResponse<Map<String, Object>> presign(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody Presign req) {
        return ApiResponse.ok(music.presign(me, req.kind(), req.contentType()));
    }

    @PostMapping("/api/v1/admin/app/music")
    @Operation(summary = "Super admin: add a royalty-free track (title, artist, category, length, licence, attribution)")
    public ApiResponse<MusicLibraryService.Track> add(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody MusicLibraryService.NewTrack req) {
        return ApiResponse.ok(music.add(me, req));
    }

    @PutMapping("/api/v1/admin/app/music/{id}/active")
    @Operation(summary = "Super admin: hide or show a track")
    public ApiResponse<MusicLibraryService.Track> setActive(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody Active req) {
        return ApiResponse.ok(music.setActive(me, id, req.active()));
    }
}
