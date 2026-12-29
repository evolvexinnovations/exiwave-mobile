package com.exiwave.notifications;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "push_outbox")
public class PushOutbox {
    @Id
    private UUID id;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Column(name = "device_id", nullable = false)
    private UUID deviceId;
    @Column(nullable = false, length = 32)
    private String type;
    @Column(name = "dedupe_key", nullable = false, unique = true, length = 128)
    private String dedupeKey;
    @Column(name = "data_json", nullable = false, length = 2048)
    private String dataJson;
    @Column(name = "high_priority", nullable = false)
    private boolean highPriority;
    @Column(nullable = false, length = 12)
    private String state = "PENDING";
    @Column(nullable = false)
    private int attempts;
    @Column(name = "next_attempt_at", nullable = false)
    private Instant nextAttemptAt;
    @Column(name = "last_error", length = 255)
    private String lastError;
    @Column(name = "provider_ticket", length = 128)
    private String providerTicket;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "sent_at")
    private Instant sentAt;
    /** 28 Dec: the provider's delivery receipt - "ok" / "error" / "none" (no receipt within 30 min); null = not checked yet. */
    @Column(name = "receipt_status", length = 16)
    private String receiptStatus;
    @Column(name = "receipt_error", length = 255)
    private String receiptError;
    @Column(name = "receipt_checked_at")
    private Instant receiptCheckedAt;

    protected PushOutbox() {}

    public PushOutbox(UUID userId, UUID deviceId, String type, String dedupeKey, String dataJson, boolean highPriority, Instant now) {
        this.id = UUID.randomUUID();
        this.userId = userId;
        this.deviceId = deviceId;
        this.type = type;
        this.dedupeKey = dedupeKey;
        this.dataJson = dataJson;
        this.highPriority = highPriority;
        this.createdAt = now;
        this.nextAttemptAt = now;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public UUID getDeviceId() { return deviceId; }
    public String getType() { return type; }
    public String getDedupeKey() { return dedupeKey; }
    public String getDataJson() { return dataJson; }
    public boolean isHighPriority() { return highPriority; }
    public String getState() { return state; }
    public int getAttempts() { return attempts; }
    public Instant getNextAttemptAt() { return nextAttemptAt; }
    public String getLastError() { return lastError; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getSentAt() { return sentAt; }
    public String getProviderTicket() { return providerTicket; }
    public String getReceiptStatus() { return receiptStatus; }
    public String getReceiptError() { return receiptError; }

    public void receipt(String status, String error, Instant now) { receiptStatus = status; receiptError = trunc(error); receiptCheckedAt = now; }

    public void sent(String ticket, Instant now) { state = "SENT"; providerTicket = ticket; sentAt = now; attempts++; }
    public void failed(String error) { state = "FAILED"; lastError = trunc(error); attempts++; }
    public void dropped(String error) { state = "DROPPED"; lastError = trunc(error); }
    public void retryLater(String error, Instant next) { attempts++; lastError = trunc(error); nextAttemptAt = next; }

    private static String trunc(String s) { return s == null ? null : s.length() > 250 ? s.substring(0, 250) : s; }
}
