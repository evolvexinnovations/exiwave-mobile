package com.exiwave.sip;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** EXI-SIP for every signed-in person: their Trust ID, security alerts, consents, and the checks the app runs. */
@RestController
@RequestMapping("/api/v1/sip")
@Tag(name = "Security (EXI-SIP)")
public class SipController {
    private final TrustService trust;
    private final DetectionService detections;
    private final ForwardIntelService forwards;
    private final UrlReputationService urls;
    private final SipAdminService admin;
    private final SipUserService users;

    public SipController(TrustService trust, DetectionService detections, ForwardIntelService forwards, UrlReputationService urls,
                         SipAdminService admin, SipUserService users) {
        this.trust = trust;
        this.detections = detections;
        this.forwards = forwards;
        this.urls = urls;
        this.admin = admin;
        this.users = users;
    }

    @GetMapping("/me")
    @Operation(summary = "My Trust ID, classification with reasons, verifications and device trust")
    public ApiResponse<TrustService.TrustView> me(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(trust.mine(me));
    }

    @GetMapping("/alerts")
    @Operation(summary = "Security alerts about my own account (new sign-ins, unusual activity)")
    public ApiResponse<List<Map<String, Object>>> alerts(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(detections.alertsFor(me.userId(), 50));
    }

    @PostMapping("/alerts/{id}/seen")
    public ApiResponse<Map<String, Boolean>> seen(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(Map.of("seen", detections.markSeen(me.userId(), id)));
    }

    @GetMapping("/consents")
    public ApiResponse<Map<String, Boolean>> consents(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(admin.consents(me.userId()));
    }

    public record ConsentRequest(@NotNull @Size(max = 32) String purpose, boolean granted) {}

    @PutMapping("/consents")
    public ApiResponse<Map<String, Boolean>> setConsent(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody ConsentRequest req) {
        return ApiResponse.ok(admin.setConsent(me.userId(), req.purpose(), req.granted()));
    }

    @GetMapping("/client-policy")
    @Operation(summary = "Switches the app applies on the phone (forward limit, link checks, sensitive-info warnings)")
    public ApiResponse<Map<String, Object>> clientPolicy() {
        return ApiResponse.ok(users.clientPolicy());
    }

    @GetMapping("/fingerprint-key")
    @Operation(summary = "This month's key for fingerprinting forwarded messages on the phone (the text never leaves it)")
    public ApiResponse<ForwardIntelService.FingerprintKey> fingerprintKey() {
        return ApiResponse.ok(forwards.key());
    }

    public record FingerprintLookup(@NotNull @Pattern(regexp = "\\d{4}-\\d{2}") String epoch, @NotNull @Pattern(regexp = "[A-Za-z0-9_-]{22,64}") String fingerprint) {}

    @PostMapping("/fingerprints/lookup")
    @Operation(summary = "A recipient asks how a forwarded message has circulated (risk + reasons), by fingerprint only")
    public ApiResponse<ForwardIntelService.ForwardCheck> lookup(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody FingerprintLookup req) {
        return ApiResponse.ok(forwards.lookup(me.userId(), Sip.Product.EXIWAVE, req.epoch(), req.fingerprint()));
    }

    @GetMapping("/url-prefixes")
    @Operation(summary = "8-character hash prefixes of listed links; the phone checks locally and asks only on a match")
    public ApiResponse<UrlReputationService.Prefixes> prefixes() {
        return ApiResponse.ok(urls.prefixes());
    }

    public record UrlCheck(@NotNull @Size(min = 1, max = 20) List<@Pattern(regexp = "[0-9a-f]{64}") String> hashes) {}

    @PostMapping("/url-check")
    @Operation(summary = "Full hashes for prefixes that matched (never the link itself)")
    public ApiResponse<List<UrlReputationService.Verdict>> urlCheck(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody UrlCheck req) {
        return ApiResponse.ok(urls.check(me.userId(), req.hashes()));
    }

    @GetMapping("/sender-risk/{userId}")
    @Operation(summary = "Shown above a chat from someone not in my contacts")
    public ApiResponse<SipUserService.SenderRisk> senderRisk(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        return ApiResponse.ok(users.senderRisk(me.userId(), userId));
    }

    public record Evidence(@Size(max = 4000) String text, boolean consent, @Pattern(regexp = "(\\d{4}-\\d{2})?") String epoch,
                           @Pattern(regexp = "([A-Za-z0-9_-]{22,64})?") String fingerprint) {}

    @PostMapping("/reports/{reportId}/evidence")
    @Operation(summary = "The reporter shares the reported message's text (with consent) and/or its forward fingerprint")
    public ApiResponse<Map<String, Object>> evidence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID reportId, @Valid @RequestBody Evidence req) {
        return ApiResponse.ok(admin.attachEvidence(me, reportId, new SipAdminService.EvidenceRequest(req.text(), req.consent(), req.epoch(), req.fingerprint())));
    }
}
