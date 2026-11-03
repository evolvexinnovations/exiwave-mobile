package com.exiwave.connect.channel;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.channel.ChannelCatalog.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@Tag(name = "ExiWave Connect — channels")
public class ConnectChannelController {
    public record ChannelInfo(List<ChannelType> channels, List<StepSupport> steps) {}

    private final ChannelCatalog channels;

    public ConnectChannelController(ChannelCatalog channels) { this.channels = channels; }

    @GetMapping("/api/v1/connect/channels")
    @Operation(summary = "Every channel with its capabilities and availability, and how each chat step renders on it")
    public ApiResponse<ChannelInfo> catalog() { return ApiResponse.ok(new ChannelInfo(channels.types(), channels.stepSupport())); }

    @GetMapping("/api/v1/connect/orgs/{orgId}/channels")
    @Operation(summary = "The organization's channels in use (per business account) and whether they answer customers right now")
    public ApiResponse<List<ConnectedChannel>> connected(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) {
        return ApiResponse.ok(channels.connected(me, orgId));
    }
}
