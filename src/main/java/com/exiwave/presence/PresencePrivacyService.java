package com.exiwave.presence;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.realtime.PresenceService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * Personal presence privacy (typing, last seen, online) and the only API that reveals someone's
 * presence. Every answer is computed from the TARGET's personal settings; group settings never widen it.
 */
@Service
public class PresencePrivacyService implements AccountDataEraser {
    public record PresenceSettingsView(boolean typingIndicators, PresencePrivacy.LastSeen lastSeen, PresencePrivacy.Online online, List<UUID> lastSeenExcept) {}
    public record UpdatePresenceSettings(Boolean typingIndicators, PresencePrivacy.LastSeen lastSeen, PresencePrivacy.Online online) {}
    /** null fields = not visible to this viewer (indistinguishable from "unknown"). */
    public record PresenceView(UUID userId, Boolean online, Instant lastSeenAt) {}

    private static final int MAX_EXCEPTIONS = 500;

    private final PresenceRepositories.Settings settings;
    private final PresenceRepositories.Exceptions exceptions;
    private final RelationshipQuery relationships;
    private final DeviceRepository devices;
    private final PresenceService presence;
    private final Clock clock;

    public PresencePrivacyService(PresenceRepositories.Settings settings, PresenceRepositories.Exceptions exceptions, RelationshipQuery relationships,
                                  DeviceRepository devices, PresenceService presence, Clock clock) {
        this.settings = settings;
        this.exceptions = exceptions;
        this.relationships = relationships;
        this.devices = devices;
        this.presence = presence;
        this.clock = clock;
    }

    public PresencePrivacy of(UUID userId) {
        return settings.findById(userId).orElseGet(() -> PresencePrivacy.defaults(userId));
    }

    public boolean typingEnabled(UUID userId) { return of(userId).isTypingEnabled(); }

    @Transactional(readOnly = true)
    public PresenceSettingsView mine(AuthenticatedUser me) {
        PresencePrivacy p = of(me.userId());
        return new PresenceSettingsView(p.isTypingEnabled(), p.getLastSeen(), p.getOnline(),
                exceptions.findByUserId(me.userId()).stream().map(PresencePrivacyException::getExcludedId).toList());
    }

    @Transactional
    public PresenceSettingsView update(AuthenticatedUser me, UpdatePresenceSettings req) {
        Instant now = clock.instant();
        PresencePrivacy p = settings.findById(me.userId()).orElseGet(() -> new PresencePrivacy(me.userId(), now));
        p.apply(req.typingIndicators(), req.lastSeen(), req.online(), now);
        settings.save(p);
        return mine(me);
    }

    @Transactional
    public PresenceSettingsView setExceptions(AuthenticatedUser me, List<UUID> excluded) {
        if (excluded.size() > MAX_EXCEPTIONS) throw ApiException.badRequest("Too many people in the list.");
        Instant now = clock.instant();
        exceptions.deleteByUserId(me.userId());
        exceptions.flush();
        for (UUID id : new LinkedHashSet<>(excluded)) if (!id.equals(me.userId())) exceptions.save(new PresencePrivacyException(me.userId(), id, now));
        return mine(me);
    }

    /** What {@code viewer} may know about {@code target}'s presence right now. */
    @Transactional(readOnly = true)
    public PresenceView presenceOf(AuthenticatedUser viewer, UUID target) {
        boolean self = viewer.userId().equals(target);
        boolean blocked = !self && relationships.isBlockedEitherDirection(viewer.userId(), target);
        PresencePrivacy p = of(target);
        boolean contact = !self && !blocked && relationships.isContact(target, viewer.userId());
        boolean excluded = !self && p.getLastSeen() == PresencePrivacy.LastSeen.CONTACTS_EXCEPT && exceptions.existsByUserIdAndExcludedId(target, viewer.userId());
        boolean lastSeenOk = PresenceRules.canSeeLastSeen(p.getLastSeen(), self, blocked, contact, excluded);
        boolean onlineOk = PresenceRules.canSeeOnline(p.getOnline(), lastSeenOk, self, blocked);
        Boolean online = onlineOk ? presence.isUserOnline(target) : null;
        Instant lastSeen = lastSeenOk ? devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(target).stream()
                .map(Device::getLastSeenAt).filter(Objects::nonNull).max(Comparator.naturalOrder()).orElse(null) : null;
        return new PresenceView(target, online, lastSeen);
    }

    @Override public String domain() { return "presence"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        settings.deleteById(userId);
        exceptions.deleteAllInvolving(userId);
    }
}
