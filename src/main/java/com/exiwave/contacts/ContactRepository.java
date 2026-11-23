package com.exiwave.contacts;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ContactRepository extends JpaRepository<Contact, UUID> {
    Page<Contact> findByOwnerIdOrderByCreatedAtDesc(UUID ownerId, Pageable pageable);
    Optional<Contact> findByOwnerIdAndContactUserId(UUID ownerId, UUID contactUserId);
    boolean existsByOwnerIdAndContactUserId(UUID ownerId, UUID contactUserId);
    long countByOwnerId(UUID ownerId);

    @Query("select c.contactUserId from Contact c where c.ownerId = :ownerId and c.contactUserId in :candidates")
    List<UUID> filterContacts(UUID ownerId, List<UUID> candidates);

    @Query("select c.contactUserId from Contact c where c.ownerId = :ownerId")
    List<UUID> findContactUserIds(UUID ownerId);

    /** Everyone who has {@code contactUserId} saved (indexed by idx_contact_contact_user). */
    @Query("select c.ownerId from Contact c where c.contactUserId = :contactUserId")
    List<UUID> findOwnerIdsByContactUserId(UUID contactUserId);

    @Modifying
    @Query("delete from Contact c where c.ownerId = :userId or c.contactUserId = :userId")
    int deleteAllInvolving(UUID userId);
}
