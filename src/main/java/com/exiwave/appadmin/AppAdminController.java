package com.exiwave.appadmin;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Admin Console → ExiWave App. Platform role for everything; feature switches need a super admin. */
@RestController
@RequestMapping("/api/v1/admin/app")
@Tag(name = "ExiWave App admin")
public class AppAdminController {
    private final AppAdminService app;

    public AppAdminController(AppAdminService app) { this.app = app; }

    public record Reason(String reason) {}
    public record Ban(UUID userId, Integer days, String reason) {}
    public record Switch(boolean enabled, String message, String reason) {}
    public record Announcement(String text, String reason, String mediaKey, String mediaType, String title, List<String> destinations) {}
    public record MediaPresignRequest(String contentType) {}

    @GetMapping("/overview")
    @Operation(summary = "Totals, daily series (active people, messages, calls, games…), app versions and platforms")
    public ApiResponse<AppAdminService.Overview> overview(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "30") int days) {
        return ApiResponse.ok(app.overview(me, days));
    }

    @GetMapping("/people/{userId}")
    @Operation(summary = "One person's use of the app (no phone number, no messages) — reason required, audited")
    public ApiResponse<AppAdminService.PersonApp> person(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId, @RequestParam String reason) {
        return ApiResponse.ok(app.person(me, userId, reason));
    }

    @GetMapping("/groups")
    public ApiResponse<AppAdminService.Page> groups(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q,
                                                    @RequestParam(required = false) String sort, @RequestParam(defaultValue = "0") int page) {
        return ApiResponse.ok(app.groupsList(me, q, sort, page));
    }

    @GetMapping("/groups/{groupId}")
    @Operation(summary = "A group's members and reports — reason required, audited")
    public ApiResponse<Map<String, Object>> group(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @RequestParam String reason) {
        return ApiResponse.ok(app.group(me, groupId, reason));
    }

    @PostMapping("/groups/{groupId}/remove")
    public ApiResponse<Map<String, Object>> removeGroup(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @RequestBody Reason req) {
        return ApiResponse.ok(app.removeGroup(me, groupId, req.reason()));
    }

    @GetMapping("/communities")
    public ApiResponse<AppAdminService.Page> communities(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q, @RequestParam(defaultValue = "0") int page) {
        return ApiResponse.ok(app.communities(me, q, page));
    }

    @GetMapping("/channels")
    public ApiResponse<AppAdminService.Page> channels(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q,
                                                      @RequestParam(required = false) String state, @RequestParam(defaultValue = "0") int page) {
        return ApiResponse.ok(app.channels(me, q, state, page));
    }

    @GetMapping("/channels/{channelId}/posts")
    public ApiResponse<List<Map<String, Object>>> channelPosts(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID channelId) {
        return ApiResponse.ok(app.channelPosts(me, channelId));
    }

    @PostMapping("/channels/{channelId}/take-down")
    public ApiResponse<Map<String, Object>> takeDown(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID channelId, @RequestBody Reason req) {
        return ApiResponse.ok(app.takeDownChannel(me, channelId, req.reason()));
    }

    @PostMapping("/channels/{channelId}/restore")
    public ApiResponse<Map<String, Object>> restore(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID channelId, @RequestBody Reason req) {
        return ApiResponse.ok(app.restoreChannel(me, channelId, req.reason()));
    }

    @PostMapping("/channels/{channelId}/posts/{postId}/remove")
    public ApiResponse<Map<String, Object>> removePost(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID channelId, @PathVariable UUID postId, @RequestBody Reason req) {
        return ApiResponse.ok(app.removeChannelPost(me, channelId, postId, req.reason()));
    }

    @GetMapping("/status/reported")
    public ApiResponse<List<Map<String, Object>>> reportedStatus(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(app.reportedStatus(me));
    }

    @PostMapping("/status/{statusId}/remove")
    public ApiResponse<Map<String, Object>> removeStatus(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID statusId, @RequestBody Reason req) {
        return ApiResponse.ok(app.removeStatus(me, statusId, req.reason()));
    }

    @GetMapping("/games")
    public ApiResponse<List<Map<String, Object>>> games(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "30") int days) {
        return ApiResponse.ok(app.gameStats(me, days));
    }

    @GetMapping("/games/{game}/leaderboard")
    public ApiResponse<List<Map<String, Object>>> leaderboard(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String game) {
        return ApiResponse.ok(app.leaderboard(me, game));
    }

    @PostMapping("/games/{game}/ratings/{userId}/reset")
    public ApiResponse<Map<String, Object>> resetRating(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String game, @PathVariable UUID userId, @RequestBody Reason req) {
        return ApiResponse.ok(app.resetRating(me, userId, game, req.reason()));
    }

    @GetMapping("/game-bans")
    public ApiResponse<List<Map<String, Object>>> gameBans(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(app.gameBans(me));
    }

    @PostMapping("/game-bans")
    public ApiResponse<Map<String, Object>> ban(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody Ban req) {
        return ApiResponse.ok(app.banFromGames(me, req.userId(), req.days(), req.reason()));
    }

    @PostMapping("/game-bans/{userId}/lift")
    public ApiResponse<Map<String, Object>> lift(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId, @RequestBody Reason req) {
        return ApiResponse.ok(app.liftGameBan(me, userId, req.reason()));
    }

    @GetMapping("/switches")
    public ApiResponse<List<FeatureSwitches.View>> switches(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(app.switches(me));
    }

    @PutMapping("/switches/{key}")
    @Operation(summary = "Super admin: turn an app feature on or off for everyone — reason required, audited")
    public ApiResponse<List<FeatureSwitches.View>> setSwitch(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String key, @RequestBody Switch req) {
        return ApiResponse.ok(app.setSwitch(me, key, req.enabled(), req.message(), req.reason()));
    }

    @PostMapping("/announcements/media/presign")
    @Operation(summary = "Super admin: a presigned upload URL for an announcement's optional image/video (Status + Chat legs only)")
    public ApiResponse<Map<String, Object>> presignAnnouncementMedia(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody MediaPresignRequest req) {
        return ApiResponse.ok(app.presignAnnouncementMedia(me, req.contentType()));
    }

    @PostMapping("/announcements")
    @Operation(summary = "Super admin: post a feature announcement that reaches every user — a post on the official ExiWave channel, a status everyone can see, and now a real direct chat message to every active user — reason required, audited")
    public ApiResponse<Map<String, Object>> announce(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody Announcement req) {
        return ApiResponse.ok(app.postAnnouncement(me, req.title(), req.text(), req.reason(), req.mediaKey(), req.mediaType(), req.destinations()));
    }

    @GetMapping("/announcements")
    @Operation(summary = "Super admin: totals plus the last 200 announcements (title, destinations, media, audience, chat delivery, status views), newest first")
    public ApiResponse<Map<String, Object>> announcements(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(app.listAnnouncements(me));
    }

    @GetMapping("/announcements/audience")
    @Operation(summary = "Super admin: who an announcement would reach right now (active users, official channel followers)")
    public ApiResponse<Map<String, Object>> announcementAudience(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(app.announcementAudience(me));
    }

    @PostMapping("/announcements/{announcementId}/remove")
    @Operation(summary = "Super admin: delete an announcement already posted — pulls back the channel post, the status, and retracts the chat message sent to every user — reason required, audited")
    public ApiResponse<Map<String, Object>> deleteAnnouncement(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID announcementId, @RequestBody Reason req) {
        return ApiResponse.ok(app.deleteAnnouncement(me, announcementId, req.reason()));
    }

    @GetMapping("/kafka-stats")
    @Operation(summary = "Super admin: consumer-group delay/lag and publish/consume counters for the Kafka message-delivery backbone (R&D phase) — {enabled:false} when Kafka is off")
    public ApiResponse<Map<String, Object>> kafkaStats(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(app.kafkaStats(me));
    }
}
