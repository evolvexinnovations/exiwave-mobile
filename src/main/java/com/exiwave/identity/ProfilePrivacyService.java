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
}
