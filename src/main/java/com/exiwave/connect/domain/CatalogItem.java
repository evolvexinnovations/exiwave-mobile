package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.Availability;
import com.exiwave.connect.domain.ConnectEnums.CatalogItemType;
import com.exiwave.connect.domain.ConnectEnums.CatalogStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A product, service or action an organization offers through ExiWave (not an inventory / price authority). */
@Entity
@Table(name = "catalog_item")
public class CatalogItem {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private CatalogItemType type;
    @Column(nullable = false, length = 120) private String name;
    @Column(nullable = false, length = 1000) private String description = "";
    @Column(nullable = false, length = 60) private String category = "";
    @Column(name = "image_url", length = 500) private String imageUrl;
    @Column(name = "display_order", nullable = false) private int displayOrder;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private Availability availability = Availability.AVAILABLE;
    @Column(name = "price_minor") private Long priceMinor;
    @Column(length = 3) private String currency;
    @Column(name = "external_id", length = 120) private String externalId;
    @Column(name = "action_type", nullable = false, length = 16) private String actionType = "NONE";
    @Column(length = 500) private String url;
    @Column(name = "workflow_id") private UUID workflowId;
    @Column(name = "service_id") private UUID serviceId;
    @Column(name = "source_id") private UUID sourceId;
    @Column(nullable = false, columnDefinition = "text") private String localized = "{}";
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private CatalogStatus status;
    @Column(name = "created_by") private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected CatalogItem() {}
    public static CatalogItem create() { CatalogItem e = new CatalogItem(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public CatalogItem setOrgId(UUID v) { this.orgId = v; return this; }
    public CatalogItemType getType() { return type; }
    public CatalogItem setType(CatalogItemType v) { this.type = v; return this; }
    public String getName() { return name; }
    public CatalogItem setName(String v) { this.name = v; return this; }
    public String getDescription() { return description; }
    public CatalogItem setDescription(String v) { this.description = v == null ? "" : v; return this; }
    public String getCategory() { return category; }
    public CatalogItem setCategory(String v) { this.category = v == null ? "" : v; return this; }
    public String getImageUrl() { return imageUrl; }
    public CatalogItem setImageUrl(String v) { this.imageUrl = v; return this; }
    public int getDisplayOrder() { return displayOrder; }
    public CatalogItem setDisplayOrder(int v) { this.displayOrder = v; return this; }
    public Availability getAvailability() { return availability; }
    public CatalogItem setAvailability(Availability v) { this.availability = v; return this; }
    public Long getPriceMinor() { return priceMinor; }
    public String getCurrency() { return currency; }
    public CatalogItem setPrice(Long minor, String currency) { this.priceMinor = minor; this.currency = currency; return this; }
    public String getExternalId() { return externalId; }
    public CatalogItem setExternalId(String v) { this.externalId = v; return this; }
    public String getActionType() { return actionType; }
    public CatalogItem setActionType(String v) { this.actionType = v; return this; }
    public String getUrl() { return url; }
    public CatalogItem setUrl(String v) { this.url = v; return this; }
    public UUID getWorkflowId() { return workflowId; }
    public CatalogItem setWorkflowId(UUID v) { this.workflowId = v; return this; }
    public UUID getServiceId() { return serviceId; }
    public CatalogItem setServiceId(UUID v) { this.serviceId = v; return this; }
    public String getLocalized() { return localized; }
    public CatalogItem setLocalized(String v) { this.localized = v; return this; }
    public CatalogStatus getStatus() { return status; }
    public CatalogItem setStatus(CatalogStatus v) { this.status = v; return this; }
    public UUID getCreatedBy() { return createdBy; }
    public CatalogItem setCreatedBy(UUID v) { this.createdBy = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public CatalogItem setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public CatalogItem setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
    public long getVersion() { return version; }
    public UUID getSourceId() { return sourceId; }
    public CatalogItem setSourceId(UUID v) { this.sourceId = v; return this; }
}
