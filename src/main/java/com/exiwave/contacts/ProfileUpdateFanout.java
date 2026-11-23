package com.exiwave.contacts;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.identity.DeviceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Tells the people who have you saved (and your own other devices) that your profile changed — so a new
 * or removed profile photo shows on their chats, contact screens and call screens right away instead of
 * after their cached profile expires (tester rows 47–49, 23 Nov). Frame: {@code profile.updated}
 * {@code { userId, avatarUpdatedAt }}; clients re-read the public profile. Online devices only — an
 * offline phone re-reads profiles when it next opens them. Best effort: never fails the caller.
 */
@Component
public class ProfileUpdateFanout {
    private static final Logger log = LoggerFactory.getLogger(ProfileUpdateFanout.class);
    /** Upper bound on people told per change (the contact cap is 5,000 per owner; most profiles have far fewer). */
    static final int MAX_WATCHERS = 5000;
    static final String TYPE = "profile.updated";

    private final ContactRepository contacts;
    private final DeviceRepository devices;
    private final ApplicationEventPublisher events;

    public ProfileUpdateFanout(ContactRepository contacts, DeviceRepository devices, ApplicationEventPublisher events) {
        this.contacts = contacts;
        this.devices = devices;
        this.events = events;
    }

    /** Call after the change is saved. {@code avatarUpdatedAt} null = the photo was removed. */
    public void profileChanged(UUID userId, Instant avatarUpdatedAt) {
        try {
            Map<String, String> data = new HashMap<>();
            data.put("userId", userId.toString());
            data.put("avatarUpdatedAt", avatarUpdatedAt == null ? "" : avatarUpdatedAt.toString());
            for (UUID u : watchers(userId)) {
                devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(u)
                        .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(u, d.getId(), TYPE, data)));
            }
        } catch (RuntimeException e) {
            log.warn("profile.updated fan-out failed for {}: {}", userId, e.getClass().getSimpleName());
        }
    }

    /** Me (my other phones/web) first, then everyone who saved me as a contact. */
    Set<UUID> watchers(UUID userId) {
        Set<UUID> out = new LinkedHashSet<>();
        out.add(userId);
        List<UUID> owners = contacts.findOwnerIdsByContactUserId(userId);
        for (UUID o : owners) {
            if (out.size() > MAX_WATCHERS) break;
            out.add(o);
        }
        return out;
    }
}
