package com.exiwave.assistant;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.memory.MemoryService;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.UUID;

/**
 * Central registry of what Exi can do, so Settings/onboarding mirror the real backend state.
 * {@code implemented} = the feature exists in this build; {@code available} = this server can offer it;
 * {@code enabled} = the user's own setting where one exists (memory). OS permissions in
 * {@code requiresPermission} are checked by the app — a setting being on is not a permission being granted.
 */
@Component
public class CapabilityRegistry {
    public record Capability(String id, boolean implemented, boolean available, boolean enabled, List<String> requiresPermission) {}

    public static final String MEMORY = "memory", CONVERSATION_HISTORY = "conversation_history", REMINDERS = "reminders",
            IMPORTANT_DATES = "important_dates", VOICE = "voice", CALLING = "calling", CONTACTS = "contacts";

    private final MemoryService memory;
    private final ExiWaveProperties props;

    public CapabilityRegistry(MemoryService memory, ExiWaveProperties props) {
        this.memory = memory;
        this.props = props;
    }

    public List<Capability> list(UUID userId) {
        boolean mem = memory.isEnabled(userId);
        // Reminders/dates are delivered by push AND realtime frames (and the app schedules local alarms), so they are available even without a push provider.
        boolean calls = props.calls() != null;
        return List.of(
                new Capability(MEMORY, true, true, mem, List.of()),
                new Capability(CONVERSATION_HISTORY, true, true, mem, List.of()),
                new Capability(REMINDERS, true, true, true, List.of("notifications")),
                new Capability(IMPORTANT_DATES, true, true, true, List.of("notifications")),
                new Capability(VOICE, true, true, true, List.of("microphone")),
                new Capability(CALLING, true, calls, true, List.of("microphone", "camera")),
                new Capability(CONTACTS, true, true, true, List.of("contacts")));
    }
}
