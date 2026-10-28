package com.exiwave.presence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

public final class PresenceRepositories {
    private PresenceRepositories() {}

    public interface Settings extends JpaRepository<PresencePrivacy, UUID> {}

    public interface Exceptions extends JpaRepository<PresencePrivacyException, PresencePrivacyException.Key> {
        List<PresencePrivacyException> findByUserId(UUID userId);
        boolean existsByUserIdAndExcludedId(UUID userId, UUID excludedId);
        @Modifying @Query("delete from PresencePrivacyException e where e.userId = :userId")
        int deleteByUserId(UUID userId);
        @Modifying @Query("delete from PresencePrivacyException e where e.userId = :userId or e.excludedId = :userId")
        int deleteAllInvolving(UUID userId);
    }
}
