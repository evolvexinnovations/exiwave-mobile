package com.exiwave.identity;

import com.exiwave.contacts.ContactRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/**
 * Decides whether a viewer may see a user's profile photo, per the owner's {@link PhotoVisibility}:
 * EVERYONE always; CONTACTS when the pair are contacts in either direction; NOBODY never. You always
 * see your own photo. Used by the avatar-bytes endpoint and the public profile timestamp.
 */
@Service
public class ProfilePrivacyService implements com.exiwave.common.lifecycle.AccountDataEraser {
    private final UserRepository users;
    private final ContactRepository contacts;

    public ProfilePrivacyService(UserRepository users, ContactRepository contacts) {
        this.users = users;
        this.contacts = contacts;
    }

    @Transactional(readOnly = true)
    public boolean canSeePhoto(UUID ownerId, UUID viewerId) {
        if (ownerId == null) return false;
        if (ownerId.equals(viewerId)) return true; // always see your own
        PhotoVisibility v = users.findById(ownerId).map(User::getPhotoVisibility).orElse(PhotoVisibility.EVERYONE);
        return switch (v) {
            case EVERYONE -> true;
            case NOBODY -> false;
            case CONTACTS -> viewerId != null && (contacts.existsByOwnerIdAndContactUserId(viewerId, ownerId)
                    || contacts.existsByOwnerIdAndContactUserId(ownerId, viewerId));
        };
    }

    /**
     * Phone-number privacy (4 Dec, EXI-SIP Privacy Guard): EVERYONE; CONTACTS = people the owner has saved;
     * NOBODY. You always see your own. People who already have the number in their phone book still know it.
     */
    @Transactional(readOnly = true)
    public boolean canSeePhone(UUID ownerId, UUID viewerId) {
        if (ownerId == null) return false;
        if (ownerId.equals(viewerId)) return true;
        Visibility v = users.findById(ownerId).map(User::getPhoneVisibility).orElse(Visibility.EVERYONE);
        return allowed(v, ownerId, viewerId);
    }

    /** "About" privacy: EVERYONE; CONTACTS = people the owner has saved; NOBODY. You always see your own. */
    @Transactional(readOnly = true)
    public boolean canSeeAbout(UUID ownerId, UUID viewerId) {
        if (ownerId == null) return false;
        if (ownerId.equals(viewerId)) return true;
        Visibility v = users.findById(ownerId).map(User::getAboutVisibility).orElse(Visibility.EVERYONE);
        return allowed(v, ownerId, viewerId);
    }

    /**
     * "Who can add me to groups": may {@code adderId} put {@code ownerId} straight into a group?
     * When not, the group sends {@code ownerId} a private invite instead (WhatsApp behaviour).
     */
    @Transactional(readOnly = true)
    public boolean canAddToGroups(UUID ownerId, UUID adderId) {
        if (ownerId == null || adderId == null) return false;
        if (ownerId.equals(adderId)) return true;
        Visibility v = users.findById(ownerId).map(User::getGroupAddVisibility).orElse(Visibility.EVERYONE);
        // 23 Dec (Group settings): "My contacts except…" = CONTACTS with some contacts left out.
        if (v == Visibility.CONTACTS && jdbc != null && Boolean.TRUE.equals(jdbc.queryForObject(
                "select exists(select 1 from group_add_exclusion where user_id = ? and excluded_id = ?)", Boolean.class, ownerId, adderId))) return false;
        return allowed(v, ownerId, adderId);
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false) private org.springframework.jdbc.core.JdbcTemplate jdbc;

    /** The contacts who may not add me to groups (used with "My contacts"). */
    @Transactional(readOnly = true)
    public java.util.List<UUID> groupAddExceptions(UUID me) {
        return jdbc.queryForList("select excluded_id from group_add_exclusion where user_id = ? order by created_at", UUID.class, me);
    }

    /** Replaces the list (at most 500 people; myself is ignored). */
    @Transactional
    public java.util.List<UUID> setGroupAddExceptions(UUID me, java.util.List<UUID> ids) {
        java.util.LinkedHashSet<UUID> set = new java.util.LinkedHashSet<>(ids == null ? java.util.List.of() : ids);
        set.remove(me);
        set.remove(null);
        if (set.size() > 500) throw com.exiwave.common.error.ApiException.badRequest("You can leave out up to 500 people.");
        jdbc.update("delete from group_add_exclusion where user_id = ?", me);
        java.sql.Timestamp now = java.sql.Timestamp.from(java.time.Instant.now());
        for (UUID id : set) {
            if (users.existsById(id)) jdbc.update("insert into group_add_exclusion(user_id, excluded_id, created_at) values (?,?,?) on conflict do nothing", me, id, now);
        }
        return groupAddExceptions(me);
    }

    private boolean allowed(Visibility v, UUID ownerId, UUID otherId) {
        return switch (v) {
            case EVERYONE -> true;
            case NOBODY -> false;
            // "My contacts" = people the OWNER saved (WhatsApp counts the owner's address book).
            case CONTACTS -> otherId != null && contacts.existsByOwnerIdAndContactUserId(ownerId, otherId);
        };
    }

    @Override public String domain() { return "group-add-exceptions"; }

    @Override
    public void eraseUserData(UUID userId) {
        if (jdbc != null) jdbc.update("delete from group_add_exclusion where user_id = ? or excluded_id = ?", userId, userId);
    }
}
