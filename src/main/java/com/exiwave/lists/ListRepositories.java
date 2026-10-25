package com.exiwave.lists;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class ListRepositories {
    private ListRepositories() {}

    public interface Lists extends JpaRepository<ShoppingList, UUID> {
        @Query("select l from ShoppingList l where l.deletedAt is null and (l.ownerId = :userId or l.id in (select s.listId from ShoppingListShare s where s.userId = :userId)) order by l.updatedAt desc")
        Page<ShoppingList> visibleTo(UUID userId, Pageable pageable);
        List<ShoppingList> findByOwnerIdAndDeletedAtIsNull(UUID ownerId);
        long countByOwnerIdAndDeletedAtIsNull(UUID ownerId);
    }

    public interface Items extends JpaRepository<ShoppingListItem, UUID> {
        List<ShoppingListItem> findByListIdAndDeletedAtIsNullOrderByCreatedAtAsc(UUID listId);
        Optional<ShoppingListItem> findByListIdAndClientItemId(UUID listId, String clientItemId);
        Optional<ShoppingListItem> findByIdAndListId(UUID id, UUID listId);
        long countByListIdAndDeletedAtIsNull(UUID listId);
        @Query("select i from ShoppingListItem i where i.listId = :listId and i.deletedAt is null and lower(i.text) = lower(:text)")
        Optional<ShoppingListItem> findActiveByText(UUID listId, String text);
    }

    public interface Shares extends JpaRepository<ShoppingListShare, ShoppingListShare.Key> {
        List<ShoppingListShare> findByListId(UUID listId);
        @Modifying @Query("delete from ShoppingListShare s where s.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Reminders extends JpaRepository<Reminder, UUID> {
        Page<Reminder> findByOwnerIdAndStateOrderByDueAtAsc(UUID ownerId, String state, Pageable pageable);
        Optional<Reminder> findByIdAndOwnerId(UUID id, UUID ownerId);
        Optional<Reminder> findByOwnerIdAndClientReminderId(UUID ownerId, String clientReminderId);
        long countByOwnerIdAndState(UUID ownerId, String state);
        List<Reminder> findByOwnerIdAndImportantDateIdAndState(UUID ownerId, UUID importantDateId, String state);
        @Query(value = "select * from reminder where state = 'SCHEDULED' and due_at <= :now order by due_at limit :limit for update skip locked", nativeQuery = true)
        List<Reminder> claimDue(Instant now, int limit);
        @Modifying @Query("delete from Reminder r where r.ownerId = :userId")
        int deleteByOwner(UUID userId);
        @Modifying @Query("delete from Reminder r where r.state <> 'SCHEDULED' and r.updatedAt < :before")
        int deleteFinishedBefore(Instant before);
        List<Reminder> findByOwnerId(UUID ownerId);
    }
}
