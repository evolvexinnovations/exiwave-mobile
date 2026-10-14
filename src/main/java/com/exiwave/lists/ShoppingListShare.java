package com.exiwave.lists;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

@Entity
@Table(name = "shopping_list_share")
@IdClass(ShoppingListShare.Key.class)
public class ShoppingListShare {
    @Id @Column(name = "list_id") private UUID listId;
    @Id @Column(name = "user_id") private UUID userId;
    @Column(nullable = false, length = 8) private String permission;   // VIEW | EDIT
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected ShoppingListShare() {}
    public ShoppingListShare(UUID listId, UUID userId, String permission, Instant now) { this.listId = listId; this.userId = userId; this.permission = permission; this.createdAt = now; }
    public UUID getListId() { return listId; }
    public UUID getUserId() { return userId; }
    public String getPermission() { return permission; }
    public boolean canEdit() { return "EDIT".equals(permission); }
    public void setPermission(String p) { this.permission = p; }

    public static class Key implements Serializable {
        private UUID listId; private UUID userId;
        public Key() {}
        public Key(UUID listId, UUID userId) { this.listId = listId; this.userId = userId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(listId, k.listId) && Objects.equals(userId, k.userId); }
        @Override public int hashCode() { return Objects.hash(listId, userId); }
    }
}
