package com.exiwave.connect.pricing;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** One price ExiWave admins can change without a release (tick subscription or a workflow size band). */
@Entity
@Table(name = "connect_price")
public class PriceEntry {
    @Id private String code;
    @Column(nullable = false) private String label;
    @Column(name = "max_units") private Integer maxUnits;
    @Column(name = "amount_paise", nullable = false) private long amountPaise;
    @Column(name = "sort_order", nullable = false) private int sortOrder;
    @Column(name = "updated_by") private UUID updatedBy;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected PriceEntry() {}
    public PriceEntry(String code, String label, Integer maxUnits, long amountPaise, int sortOrder, Instant now) {
        this.code = code; this.label = label; this.maxUnits = maxUnits; this.amountPaise = amountPaise; this.sortOrder = sortOrder; this.updatedAt = now;
    }

    public String getCode() { return code; }
    public String getLabel() { return label; }
    public Integer getMaxUnits() { return maxUnits; }
    public long getAmountPaise() { return amountPaise; }
    public int getSortOrder() { return sortOrder; }
    public UUID getUpdatedBy() { return updatedBy; }
    public Instant getUpdatedAt() { return updatedAt; }
    public boolean isBand() { return code.startsWith("WF_"); }
    PriceEntry update(String label, Integer maxUnits, long amountPaise, UUID by, Instant now) {
        this.label = label; this.maxUnits = maxUnits; this.amountPaise = amountPaise; this.updatedBy = by; this.updatedAt = now; return this;
    }
}
