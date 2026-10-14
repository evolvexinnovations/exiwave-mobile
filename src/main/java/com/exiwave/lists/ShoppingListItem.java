package com.exiwave.lists;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "shopping_list_item")
public class ShoppingListItem {
    @Id private UUID id;
    @Column(name = "list_id", nullable = false) private UUID listId;
    @Column(name = "client_item_id", length = 64) private String clientItemId;
    @Column(nullable = false, length = 200) private String text;
    @Column(length = 32) private String quantity;
    @Column(name = "completed_at") private Instant completedAt;
    @Column(name = "created_by", nullable = false) private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(name = "deleted_at") private Instant deletedAt;

    protected ShoppingListItem() {}
    public ShoppingListItem(UUID listId, String clientItemId, String text, String quantity, UUID createdBy, Instant now) {
        this.id = UUID.randomUUID(); this.listId = listId; this.clientItemId = clientItemId; this.text = text; this.quantity = quantity;
        this.createdBy = createdBy; this.createdAt = now; this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getListId() { return listId; }
    public String getClientItemId() { return clientItemId; }
    public String getText() { return text; }
    public String getQuantity() { return quantity; }
    public Instant getCompletedAt() { return completedAt; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public boolean isDeleted() { return deletedAt != null; }
    public void update(String text, String quantity, Boolean completed, Instant now) {
        if (text != null) this.text = text;
        if (quantity != null) this.quantity = quantity.isBlank() ? null : quantity;
        if (completed != null) this.completedAt = completed ? now : null;
        this.updatedAt = now;
    }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
}
