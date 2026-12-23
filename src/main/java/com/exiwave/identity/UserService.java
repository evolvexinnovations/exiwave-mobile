package com.exiwave.identity;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.BotUsers;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.UserDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class UserService {
    private final UserRepository users;
    private final ProfilePrivacyService privacy;
    private final Clock clock;
    private UserAvatarRepository avatars;

    /** Optional (unit tests build the service without it): tells MeView whether the photo is an animated GIF. */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setAvatars(UserAvatarRepository avatars) { this.avatars = avatars; }

    public UserService(UserRepository users, ProfilePrivacyService privacy, Clock clock) {
        this.users = users;
        this.privacy = privacy;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public MeView me(AuthenticatedUser me) {
        User u = require(me.userId());
        return new MeView(u.getId(), u.getDisplayName(), u.getAbout(), u.getPhoneRegion(), u.getPhoneE164(), u.getState().name(),
                u.getAvatarUpdatedAt(), u.getPhotoVisibility(), u.getCreatedAt(), u.getDeletionRequestedAt(),
                u.getGroupAddVisibility(), u.getAboutVisibility(), u.hasTwoStepPin(), u.getUsername(), u.getLanguages(), u.getPhoneVisibility(),
                u.getAvatarUpdatedAt() != null && avatars != null && avatars.contentTypeOf(u.getId()).map("image/gif"::equals).orElse(false));
    }

    @Transactional
    public MeView updateProfile(AuthenticatedUser me, UpdateProfile req) {
        User u = require(me.userId());
        u.updateProfile(req.displayName() == null ? null : req.displayName().trim(), req.about() == null ? null : req.about().trim(),
                clock.instant());
        if (req.photoVisibility() != null) u.setPhotoVisibility(req.photoVisibility());
        if (req.groupAddVisibility() != null) u.setGroupAddVisibility(req.groupAddVisibility());
        if (req.aboutVisibility() != null) u.setAboutVisibility(req.aboutVisibility());
        if (req.phoneVisibility() != null) u.setPhoneVisibility(req.phoneVisibility());
        if (req.languages() != null) u.setLanguages(normalizeLanguages(req.languages()), clock.instant());
        users.save(u);
        return me(me);
    }

    /** Lower-cased, de-duplicated (order kept), at most 5 codes of 2–3 letters. Bean validation checks the request too. */
    static List<String> normalizeLanguages(List<String> raw) {
        java.util.LinkedHashSet<String> out = new java.util.LinkedHashSet<>();
        for (String c : raw) {
            String code = c == null ? "" : c.trim().toLowerCase(java.util.Locale.ROOT);
            if (!code.matches("[a-z]{2,3}")) throw ApiException.badRequest("Use language codes like en, te or hi.");
            out.add(code);
        }
        if (out.size() > 5) throw ApiException.badRequest("Pick up to 5 languages.");
        return List.copyOf(out);
    }

    @Transactional(readOnly = true)
    public PublicProfile publicProfile(UUID userId, UUID viewerId) {
        if (BotUsers.isBot(userId)) throw ApiException.notFound("User");
        User u = require(userId);
        if (u.getState() == UserState.DELETED) throw ApiException.notFound("User");
        // Hide the cache-busting timestamp when the viewer may not see the photo, so the client never fetches it.
        Instant avatarAt = privacy.canSeePhoto(userId, viewerId) ? u.getAvatarUpdatedAt() : null;
        String about = privacy.canSeeAbout(userId, viewerId) ? u.getAbout() : null;
        // 4 Dec (EXI-SIP Privacy Guard): the number only for those the owner allows.
        String phone = privacy.canSeePhone(userId, viewerId) ? u.getPhoneE164() : null;
        return new PublicProfile(u.getId(), u.getDisplayName(), about, phone, avatarAt, u.getLanguages());
    }

    /** The owner's About as {@code viewerId} may see it (null when their About privacy hides it). */
    @Transactional(readOnly = true)
    public String visibleAbout(UUID ownerId, UUID viewerId, String about) {
        return about == null || privacy.canSeeAbout(ownerId, viewerId) ? about : null;
    }

    @Transactional(readOnly = true)
    public Map<UUID, PublicProfile> publicProfiles(List<UUID> ids) {
        return users.findAllById(ids).stream().filter(u -> u.getState() != UserState.DELETED).filter(u -> !BotUsers.isBot(u.getId()))
                .collect(Collectors.toMap(User::getId, u -> new PublicProfile(u.getId(), u.getDisplayName(), u.getAbout(), u.getPhoneE164(), u.getAvatarUpdatedAt(), u.getLanguages())));
    }

    /** Whether a human account exists and is ACTIVE; computer players ({@link BotUsers}) are never "there". */
    @Transactional(readOnly = true)
    public boolean existsActive(UUID userId) {
        if (BotUsers.isBot(userId)) return false;
        return users.findById(userId).map(User::isActive).orElse(false);
    }

    public User require(UUID userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.notFound("User"));
    }
}
