package com.exiwave.appadmin;

import com.exiwave.common.api.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** 13 Dec: what's switched on (Admin Console → ExiWave App → Feature switches), so the apps can hide what's off. */
@RestController
public class AppFeaturesController {
    private final FeatureSwitches features;

    public AppFeaturesController(FeatureSwitches features) { this.features = features; }

    @GetMapping("/api/v1/app/features")
    @Operation(summary = "Which app features are on, e.g. {\"BUSINESSES\": false}. Any signed-in user.")
    public ApiResponse<Map<String, Boolean>> features() { return ApiResponse.ok(features.states()); }
}
