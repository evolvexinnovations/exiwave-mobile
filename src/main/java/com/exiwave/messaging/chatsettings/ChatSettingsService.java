package com.exiwave.messaging.chatsettings;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import jakarta.validation.constraints.Size;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;

/**
 * Chat settings shared by all of a user's devices (WhatsApp keeps pin / archive / mute / favourites / unread mark / starred /
 * clear / delete in sync between the phone and linked devices). Every change is pushed to the user's other devices as a
 * {@code chat-settings.updated} frame. Only conversation keys, flags and opaque message ids are stored; never content.
 */
@Service
public class ChatSettingsService implements AccountDataEraser {
    public static final int MAX_PINNED = 3;
    public static final int MAX_STARRED = 5000;
    public static final long MUTE_ALWAYS = -1L;
    private static final Pattern KEY = Pattern.compile("^(direct|group):[0-9a-fA-F-]{36}$");
    private static final Pattern MESSAGE_ID = Pattern.compile("^[A-Za-z0-9._:-]{1,80}$");

    private final ChatSettingsRepositories.Settings settings;
    private final ChatSettingsRepositories.Starred starred;
    private final DeviceRepository devices;
    private final ApplicationEventPublisher events;
    private final RateLimiter rateLimiter;
    private final Clock clock;

    public ChatSettingsService(ChatSettingsRepositories.Settings settings, ChatSettingsRepositories.Starred starred, DeviceRepository devices,
                               ApplicationEventPublisher events, RateLimiter rateLimiter, Clock clock) {
        this.settings = settings; this.starred = starred; this.devices = devices; this.events = events; this.rateLimiter = rateLimiter; this.clock = clock;
    }

    public record ChatSettingView(String conversationKey, boolean pinned, Instant pinnedAt, boolean archived, boolean favourite,
                                  boolean markedUnread, Long mutedUntil, Instant clearedAt, Instant deletedAt, long version, Instant updatedAt,
                                  List<String> starred) {}
    public record StarView(String conversationKey, String messageId, Instant starredAt) {}
    public record AllSettings(List<ChatSettingView> chats, List<StarView> starred, Instant serverTime) {}

    /**
     * A partial change: only the fields present are applied. {@code mutedUntil}: epoch ms, -1 = always, 0 = unmute.
     * {@code clearedAt}: clear the chat up to this time (defaults to now). {@code delete}: delete the chat (clears it too).
     */
    public record Patch(Boolean pinned, Boolean archived, Boolean favourite, Boolean markedUnread, Long mutedUntil,
                        Boolean clear, Instant clearedAt, Boolean delete,
                        @Size(max = 200) List<String> star, @Size(max = 200) List<String> unstar) {}

    @Transactional(readOnly = true)
    public AllSettings all(AuthenticatedUser me) {
        Map<String, List<String>> starsByKey = new HashMap<>();
        List<StarView> stars = new ArrayList<>();
        for (ChatStarred s : starred.findByUserIdOrderByStarredAtDesc(me.userId())) {
            stars.add(new StarView(s.getConversationKey(), s.getMessageId(), s.getStarredAt()));
            starsByKey.computeIfAbsent(s.getConversationKey(), k -> new ArrayList<>()).add(s.getMessageId());
        }
        List<ChatSettingView> chats = settings.findByUserId(me.userId()).stream()
                .map(s -> view(s, starsByKey.getOrDefault(s.getConversationKey(), List.of()))).toList();
        return new AllSettings(chats, stars, clock.instant());
    }

    @Transactional
    public ChatSettingView update(AuthenticatedUser me, String conversationKey, Patch p) {
        rateLimiter.check("chat-settings:" + me.deviceId(), 300, Duration.ofMinutes(1));
        if (conversationKey == null || !KEY.matcher(conversationKey).matches()) throw ApiException.badRequest("Unknown chat.");
        String key = conversationKey.toLowerCase(Locale.ROOT);
        Instant now = clock.instant().truncatedTo(java.time.temporal.ChronoUnit.MICROS); // what Postgres keeps
        ChatSetting s = settings.findById(new ChatSetting.Key(me.userId(), key)).orElseGet(() -> new ChatSetting(me.userId(), key, now));

        if (Boolean.TRUE.equals(p.delete())) {
            s.delete(clampTime(p.clearedAt(), now));
            starred.deleteByUserIdAndConversationKey(me.userId(), key);
        } else if (Boolean.TRUE.equals(p.clear()) || p.clearedAt() != null) {
            s.clearUpTo(clampTime(p.clearedAt(), now));
            starred.deleteByUserIdAndConversationKey(me.userId(), key);
        }
        if (p.archived() != null) s.setArchived(p.archived());
        if (p.pinned() != null) {
            if (p.pinned() && !s.isPinned() && settings.countPinnedExcept(me.userId(), key) >= MAX_PINNED)
                throw ApiException.conflict("You can only pin up to " + MAX_PINNED + " chats.");
            s.setPinned(p.pinned(), now);
        }
        if (p.favourite() != null) s.setFavourite(p.favourite());
        if (p.markedUnread() != null) s.setMarkedUnread(p.markedUnread());
        if (p.mutedUntil() != null) {
            long v = p.mutedUntil();
            if (v != MUTE_ALWAYS && v < 0) throw ApiException.badRequest("Invalid mute time.");
            s.setMutedUntil(v == 0 ? null : v);
        }
        if (p.star() != null || p.unstar() != null) {
            for (String id : Optional.ofNullable(p.unstar()).orElse(List.of())) {
                if (validId(id)) starred.deleteById(new ChatStarred.Key(me.userId(), key, id));
            }
            List<String> add = Optional.ofNullable(p.star()).orElse(List.of()).stream().filter(this::validId).distinct().toList();
            if (!add.isEmpty()) {
                if (starred.countByUserId(me.userId()) + add.size() > MAX_STARRED) throw ApiException.conflict("Too many starred messages. Unstar some first.");
                for (String id : add) {
                    ChatStarred.Key k = new ChatStarred.Key(me.userId(), key, id);
                    if (!starred.existsById(k)) starred.save(new ChatStarred(me.userId(), key, id, now));
                }
            }
        }
        s.touch(now);
        settings.save(s);
        List<String> stars = starred.findByUserIdAndConversationKey(me.userId(), key).stream()
                .sorted(Comparator.comparing(ChatStarred::getStarredAt).reversed()).map(ChatStarred::getMessageId).toList();
        ChatSettingView v = view(s, stars);
        // Every other device of this user applies the change (after commit).
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId())) {
            if (!d.getId().equals(me.deviceId())) events.publishEvent(new DomainEvents.RealtimeFrame(me.userId(), d.getId(), "chat-settings.updated", v));
        }
        return v;
    }

    private boolean validId(String id) { return id != null && MESSAGE_ID.matcher(id).matches(); }

    /** A device's clear time is accepted if it isn't more than a day ahead of the server (clock skew); otherwise now. */
    private static Instant clampTime(Instant at, Instant now) {
        if (at == null) return now;
        return at.isAfter(now.plus(Duration.ofDays(1))) ? now : at.truncatedTo(java.time.temporal.ChronoUnit.MICROS);
    }

    private static ChatSettingView view(ChatSetting s, List<String> stars) {
        return new ChatSettingView(s.getConversationKey(), s.isPinned(), s.getPinnedAt(), s.isArchived(), s.isFavourite(), s.isMarkedUnread(),
                s.getMutedUntil(), s.getClearedAt(), s.getDeletedAt(), s.getVersion(), s.getUpdatedAt(), stars);
    }

    @Override public String domain() { return "chat-settings"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        starred.deleteByUserId(userId);
        settings.deleteByUserId(userId);
    }
}
