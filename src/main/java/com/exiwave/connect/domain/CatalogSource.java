package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Where a business's catalog is imported from: an HTTP connector, a path, and a field mapping. */
@Entity
@Table(name = "catalog_source")
public class CatalogSource {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(nullable = false, length = 80) private String name;
    @Column(name = "connector_id", nullable = false) private UUID connectorId;
    @Column(nullable = false, length = 300) private String path = "";
    @Column(name = "items_path", nullable = false, length = 120) private String itemsPath = "";
    @Column(nullable = false, columnDefinition = "text") private String mapping;
    @Column(name = "item_type", nullable = false, length = 16) private String itemType = "PRODUCT";
    @Column(nullable = false, length = 16) private String publish = "DRAFT";
    @Column(name = "interval_minutes") private Integer intervalMinutes;
    @Column(name = "next_sync_at") private Instant nextSyncAt;
    @Column(nullable = false, length = 16) private String status = "ACTIVE";
    @Column(name = "last_sync_at") private Instant lastSyncAt;
    @Column(name = "last_outcome", length = 16) private String lastOutcome;
    @Column(name = "last_summary", length = 1000) private String lastSummary;
    @Column(name = "created_by") private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected CatalogSource() {}

    public static CatalogSource create() { CatalogSource e = new CatalogSource(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public CatalogSource setOrgId(UUID v) { this.orgId = v; return this; }
    public String getName() { return name; }
    public CatalogSource setName(String v) { this.name = v; return this; }
    public UUID getConnectorId() { return connectorId; }
    public CatalogSource setConnectorId(UUID v) { this.connectorId = v; return this; }
    public String getPath() { return path; }
    public CatalogSource setPath(String v) { this.path = v == null ? "" : v; return this; }
    public String getItemsPath() { return itemsPath; }
    public CatalogSource setItemsPath(String v) { this.itemsPath = v == null ? "" : v; return this; }
    public String getMapping() { return mapping; }
    public CatalogSource setMapping(String v) { this.mapping = v; return this; }
    public String getItemType() { return itemType; }
    public CatalogSource setItemType(String v) { this.itemType = v; return this; }
    public String getPublish() { return publish; }
    public CatalogSource setPublish(String v) { this.publish = v; return this; }
    public Integer getIntervalMinutes() { return intervalMinutes; }
    public CatalogSource setIntervalMinutes(Integer v) { this.intervalMinutes = v; return this; }
    public Instant getNextSyncAt() { return nextSyncAt; }
    public CatalogSource setNextSyncAt(Instant v) { this.nextSyncAt = v; return this; }
    public String getStatus() { return status; }
    public CatalogSource setStatus(String v) { this.status = v; return this; }
    public Instant getLastSyncAt() { return lastSyncAt; }
    public String getLastOutcome() { return lastOutcome; }
    public String getLastSummary() { return lastSummary; }
    public CatalogSource recordSync(Instant at, String outcome, String summary) { this.lastSyncAt = at; this.lastOutcome = outcome; this.lastSummary = summary; return this; }
    public UUID getCreatedBy() { return createdBy; }
    public CatalogSource setCreatedBy(UUID v) { this.createdBy = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public CatalogSource setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public CatalogSource setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
    public long getVersion() { return version; }
}
