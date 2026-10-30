package com.exiwave.identity;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface UserRepository extends JpaRepository<User, UUID> {
    Optional<User> findByPhoneHash(String phoneHash);
    Optional<User> findByUsername(String username);

    @Query("select u from User u where lower(u.email) = lower(:email)")
    Optional<User> findByEmail(String email);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.phoneHash = :phoneHash")
    Optional<User> lockByPhoneHash(String phoneHash);

    List<User> findByPhoneHashIn(List<String> phoneHashes);

    @Query("select u from User u where u.state = com.exiwave.identity.UserState.DELETION_REQUESTED and u.deletionRequestedAt < :before")
    List<User> findDueForDeletion(Instant before, org.springframework.data.domain.Pageable pageable);
}
