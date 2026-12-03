package com.exiwave.identity;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.DeviceDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/devices")
@Validated
@Tag(name = "Devices")
public class DeviceController {
    private final DeviceService devices;

    public DeviceController(DeviceService devices) {
        this.devices = devices;
    }

    @GetMapping
    public ApiResponse<List<DeviceView>> list(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(devices.list(me));
    }

    @PatchMapping("/{deviceId}")
    public ApiResponse<DeviceView> rename(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID deviceId,
                                          @Valid @RequestBody RenameRequest req) {
        return ApiResponse.ok(devices.rename(me, deviceId, req));
    }

    @DeleteMapping("/{deviceId}")
    public ApiResponse<Void> revoke(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID deviceId) {
        devices.revoke(me, deviceId);
        return ApiResponse.ok();
    }

    /** This phone's identity: Android ID / iOS vendor id, model, manufacturer, OS (no IMEI: blocked by Android 10+). */
    @PutMapping("/me/identity")
    public ApiResponse<DeviceView> identity(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody com.exiwave.identity.dto.DeviceDtos.DeviceIdentity req) {
        return ApiResponse.ok(devices.setIdentity(me, req));
    }

    @PutMapping("/me/push-token")
    public ApiResponse<Void> pushToken(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody PushTokenRequest req) {
        devices.setPushToken(me, req);
        return ApiResponse.ok();
    }

    @DeleteMapping("/me/push-token")
    public ApiResponse<Void> clearPushToken(@AuthenticationPrincipal AuthenticatedUser me) {
        devices.clearPushToken(me);
        return ApiResponse.ok();
    }

    @PutMapping("/me/keys")
    public ApiResponse<DeviceView> publishKeys(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody PublishKeysRequest req) {
        return ApiResponse.ok(devices.publishKeys(me, req));
    }

    @PostMapping("/me/keys/one-time")
    public ApiResponse<Map<String, Integer>> replenish(@AuthenticationPrincipal AuthenticatedUser me,
                                                       @RequestBody @Size(max = 100) List<@Size(max = 256) String> prekeys) {
        return ApiResponse.ok(Map.of("available", devices.replenishOneTimePrekeys(me, prekeys)));
    }
}
