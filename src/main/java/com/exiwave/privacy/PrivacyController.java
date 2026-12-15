package com.exiwave.privacy;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.privacy.dto.PrivacyDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/privacy")
@Tag(name = "Privacy", description = "Who can call/message you, schedules, quiet hours, DND, per-person exceptions")
public class PrivacyController {
    private final PolicyService policies;
    private final CommunicationAuthorizationService authz;

    public PrivacyController(PolicyService policies, CommunicationAuthorizationService authz) {
        this.policies = policies;
        this.authz = authz;
    }

    @GetMapping("/policy")
    public ApiResponse<PolicyView> get(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(policies.view(me));
    }

    @PatchMapping("/policy")
    public ApiResponse<PolicyView> update(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody UpdatePolicy req) {
        return ApiResponse.ok(policies.update(me, req));
    }

    @PutMapping("/policy/schedule/{channel}")
    public ApiResponse<PolicyView> schedule(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable Channel channel,
                                            @Valid @RequestBody ReplaceSchedule req) {
        return ApiResponse.ok(policies.replaceSchedule(me, channel, req));
    }

    /** 12 Dec: Timer Rule - hold off one-to-one calls (CALL) or messages (MESSAGE) from startsAt until endsAt. */
    @PutMapping("/policy/timer/{channel}")
    public ApiResponse<PolicyView> setTimer(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable Channel channel,
                                            @Valid @RequestBody SetTimerRule req) {
        return ApiResponse.ok(policies.setTimerRule(me, channel, req));
    }

    @DeleteMapping("/policy/timer/{channel}")
    public ApiResponse<PolicyView> clearTimer(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable Channel channel) {
        return ApiResponse.ok(policies.clearTimerRule(me, channel));
    }

    @PutMapping("/policy/people/{userId}")
    public ApiResponse<PolicyView> setPerson(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId,
                                             @Valid @RequestBody SetPersonRule req) {
        return ApiResponse.ok(policies.setPersonRule(me, userId, req));
    }

    @DeleteMapping("/policy/people/{userId}/{channel}")
    public ApiResponse<PolicyView> removePerson(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId,
                                                @PathVariable Channel channel) {
        return ApiResponse.ok(policies.removePersonRule(me, userId, channel));
    }

    @PostMapping("/policy/overrides")
    public ApiResponse<PolicyView> override(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody CreateOverride req) {
        return ApiResponse.ok(policies.createOverride(me, req));
    }

    @DeleteMapping("/policy/overrides/{id}")
    public ApiResponse<PolicyView> deleteOverride(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(policies.deleteOverride(me, id));
    }

    /** "Can I reach this person now?" — yes/no only; the recipient's configuration is never disclosed. */
    @GetMapping("/check")
    public ApiResponse<CheckResult> check(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam UUID userId,
                                          @RequestParam Channel channel) {
        Decision d = authz.authorize(me.userId(), userId, channel);
        return ApiResponse.ok(new CheckResult(userId, channel, d.authorized()));
    }
}
