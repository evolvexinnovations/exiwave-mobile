package com.exiwave.appadmin;

import com.exiwave.assistant.ExiAccess;
import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.identity.PhoneNumbers;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/**
 * Admin Console → ExiWave App → Exi access (6 Dec, owner): the Exi beta (how many places, prompts a day) and
 * per-number access (complete access, a daily limit, or none). Super admin only; every change needs a reason
 * and is audited. Phone numbers are shown only here.
 */
@RestController
@RequestMapping("/api/v1/admin/app/exi-access")
@Tag(name = "ExiWave App admin")
public class ExiAccessAdminController {
    private final ExiAccess exi;
    private final ConnectAccess access;
    private final AuditService audit;
    private final PhoneNumbers phones;

    private final java.time.Clock clock;
    private final java.time.ZoneId zone;

    public ExiAccessAdminController(ExiAccess exi, ConnectAccess access, AuditService audit, PhoneNumbers phones, java.time.Clock clock,
                                    @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.quota-zone:Asia/Kolkata}") String zone) {
        this.exi = exi;
        this.access = access;
        this.audit = audit;
        this.phones = phones;
        this.clock = clock;
        this.zone = java.time.ZoneId.of(zone);
    }

    public record Reason(String reason) {}
    public record PeoplePage(java.util.List<java.util.Map<String, Object>> rows, int page, boolean more) {}

    @GetMapping("/people")
    @Operation(summary = "Super admin: people in the Exi beta — picked, removed by an admin, or not picked; search by name, Trust ID or full phone number")
    public ApiResponse<PeoplePage> people(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "picked") String filter,
                                          @RequestParam(required = false) String q, @RequestParam(defaultValue = "0") int page) {
        access.requireSuperAdmin(me);
        String e164 = null;
        if (q != null && q.replaceAll("[\\s()-]", "").matches("^\\+?\\d{8,15}$")) {
            String raw = q.replaceAll("[\\s()-]", "");
            e164 = phones.normalize(raw.startsWith("+") ? raw : "+91" + raw).e164();
        }
        var rows = exi.people(filter, e164 == null ? q : null, e164, java.time.LocalDate.now(clock.withZone(zone)), page);
        boolean more = rows.size() > 50;
        return ApiResponse.ok(new PeoplePage(more ? rows.subList(0, 50) : rows, page, more));
    }

    @PostMapping("/people/{userId}/remove")
    @Operation(summary = "Super admin: take Exi away from someone picked in the beta — reason required, audited; a new draw never gives it back")
    public ApiResponse<ExiAccess.Overview> remove(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable java.util.UUID userId, @RequestBody Reason req) {
        access.requireSuperAdmin(me);
        String why = AppAdminService.reason(req.reason());
        if (!exi.exists(userId)) throw com.exiwave.common.error.ApiException.notFound("User");
        exi.setPicked(userId, false, me.userId());
        audit.record(me.userId(), me.deviceId(), "EXI_ACCESS_REMOVED", "user", userId.toString(), "SUCCESS", why);
        return ApiResponse.ok(exi.overview());
    }

    @PostMapping("/people/{userId}/give")
    @Operation(summary = "Super admin: give someone Exi in the beta (10 a day) — reason required, audited")
    public ApiResponse<ExiAccess.Overview> give(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable java.util.UUID userId, @RequestBody Reason req) {
        access.requireSuperAdmin(me);
        String why = AppAdminService.reason(req.reason());
        if (!exi.exists(userId)) throw com.exiwave.common.error.ApiException.notFound("User");
        exi.setPicked(userId, true, me.userId());
        audit.record(me.userId(), me.deviceId(), "EXI_ACCESS_GIVEN", "user", userId.toString(), "SUCCESS", why);
        return ApiResponse.ok(exi.overview());
    }

    public record SettingsReq(boolean betaEnabled, int betaOneIn, int betaDailyLimit, String reason) {}
    public record GrantReq(String phoneNumber, String plan, Integer dailyLimit, String note, String reason) {}

    @GetMapping
    @Operation(summary = "Super admin: beta settings, how many drawn / picked, and per-number access")
    public ApiResponse<ExiAccess.Overview> overview(@AuthenticationPrincipal AuthenticatedUser me) {
        access.requireSuperAdmin(me);
        return ApiResponse.ok(exi.overview());
    }

    @PutMapping("/settings")
    @Operation(summary = "Super admin: beta on/off, odds (1 in N), prompts a day — reason required, audited")
    public ApiResponse<ExiAccess.Overview> settings(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody SettingsReq req) {
        access.requireSuperAdmin(me);
        String why = AppAdminService.reason(req.reason());
        exi.saveSettings(new ExiAccess.Settings(req.betaEnabled(), req.betaOneIn(), req.betaDailyLimit()), me.userId());
        audit.record(me.userId(), me.deviceId(), "EXI_ACCESS_SETTINGS_SAVED", "exi", "beta", "SUCCESS",
                (req.betaEnabled() ? "ON" : "OFF") + " oneIn=" + req.betaOneIn() + " daily=" + req.betaDailyLimit() + " | " + why);
        return ApiResponse.ok(exi.overview());
    }

    @PutMapping("/grants")
    @Operation(summary = "Super admin: give a phone number complete access (UNLIMITED), a daily limit (LIMITED) or none (BLOCKED)")
    public ApiResponse<ExiAccess.Overview> grant(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody GrantReq req) {
        access.requireSuperAdmin(me);
        String why = AppAdminService.reason(req.reason());
        String e164 = phones.normalize(req.phoneNumber()).e164();
        String plan = req.plan() == null ? "" : req.plan().trim().toUpperCase();
        exi.grant(e164, plan, req.dailyLimit(), req.note(), me.userId());
        audit.record(me.userId(), me.deviceId(), "EXI_ACCESS_GRANTED", "exi", phones.hash(e164), "SUCCESS",
                plan + ("LIMITED".equals(plan) ? " " + req.dailyLimit() + "/day" : "") + " | " + why);
        return ApiResponse.ok(exi.overview());
    }

    public record GroupRewardReq(boolean enabled, int minMembers, int days, int dailyLimit, String reason) {}

    @PutMapping("/group-reward")
    @Operation(summary = "Super admin: Exi for admins of big groups - on/off, group size, how many days, prompts a day; reason required, audited")
    public ApiResponse<ExiAccess.Overview> groupReward(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody GroupRewardReq req) {
        access.requireSuperAdmin(me);
        String why = AppAdminService.reason(req.reason());
        exi.saveGroupReward(new ExiAccess.GroupReward(req.enabled(), req.minMembers(), req.days(), req.dailyLimit()), me.userId());
        audit.record(me.userId(), me.deviceId(), "EXI_GROUP_REWARD_SAVED", "exi", "group-reward", "SUCCESS",
                (req.enabled() ? "ON" : "OFF") + " min=" + req.minMembers() + " days=" + req.days() + " daily=" + req.dailyLimit() + " | " + why);
        return ApiResponse.ok(exi.overview());
    }

    public record RevokeReq(String phoneNumber, String reason) {}

    @PostMapping("/grants/remove")
    @Operation(summary = "Super admin: remove a number's own access rule (it then follows the beta) — reason required, audited")
    public ApiResponse<ExiAccess.Overview> revoke(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody RevokeReq req) {
        access.requireSuperAdmin(me);
        String why = AppAdminService.reason(req.reason());
        String e164 = phones.normalize(req.phoneNumber()).e164();
        boolean removed = exi.revoke(e164);
        audit.record(me.userId(), me.deviceId(), "EXI_ACCESS_REVOKED", "exi", phones.hash(e164), removed ? "SUCCESS" : "NOT_FOUND", why);
        return ApiResponse.ok(exi.overview());
    }
}
