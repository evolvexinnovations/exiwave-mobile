package com.exiwave.contacts;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "contact")
public class Contact {
    @Id
    private UUID id;
    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;
    @Column(name = "contact_user_id", nullable = false)
    private UUID contactUserId;
    @Column(length = 80)
    private String alias;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected Contact() {}

    public Contact(UUID ownerId, UUID contactUserId, String alias, Instant now) {
        this.id = UUID.randomUUID();
        this.ownerId = ownerId;
        this.contactUserId = contactUserId;
        this.alias = alias;
        this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public UUID getContactUserId() { return contactUserId; }
    public String getAlias() { return alias; }
    public Instant getCreatedAt() { return createdAt; }
    public void setAlias(String alias) { this.alias = alias; }
}
