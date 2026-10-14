package com.exiwave.lists;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "shopping_list")
public class ShoppingList {
    @Id private UUID id;
    @Column(name = "owner_id", nullable = false) private UUID ownerId;
    @Column(nullable = false, length = 100) private String name;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(name = "deleted_at") private Instant deletedAt;
    @Version private long version;

    protected ShoppingList() {}
    public ShoppingList(UUID ownerId, String name, Instant now) { this.id = UUID.randomUUID(); this.ownerId = ownerId; this.name = name; this.createdAt = now; this.updatedAt = now; }

    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getName() { return name; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }
    public boolean isDeleted() { return deletedAt != null; }
    public void rename(String name, Instant now) { this.name = name; this.updatedAt = now; }
    public void touch(Instant now) { this.updatedAt = now; }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
}
