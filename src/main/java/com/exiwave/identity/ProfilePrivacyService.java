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
public class ProfilePrivacyService {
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
        return allowed(v, ownerId, adderId);
    }

    private boolean allowed(Visibility v, UUID ownerId, UUID otherId) {
        return switch (v) {
            case EVERYONE -> true;
            case NOBODY -> false;
            // "My contacts" = people the OWNER saved (WhatsApp counts the owner's address book).
            case CONTACTS -> otherId != null && contacts.existsByOwnerIdAndContactUserId(ownerId, otherId);
        };
    }
}
