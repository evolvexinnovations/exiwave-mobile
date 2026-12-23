package com.exiwave.channels;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** 23 Dec: one payment for a channel verification plan (Razorpay order → paid → used by a request or a renewal). */
@Entity
@Table(name = "channel_verification_payment")
public class ChannelVerificationPayment {
    @Id private UUID id;
    @Column(name = "channel_id", nullable = false) private UUID channelId;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(nullable = false, length = 8) private String plan;
    @Column(name = "amount_paise", nullable = false) private long amountPaise;
    @Column(nullable = false, length = 3) private String currency;
    @Column(nullable = false, length = 16) private String provider;
    @Column(name = "provider_order_id", nullable = false, length = 64) private String providerOrderId;
    @Column(name = "provider_payment_id", length = 64) private String providerPaymentId;
    @Column(nullable = false, length = 12) private String status;
    @Column(name = "request_id") private UUID requestId;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "paid_at") private Instant paidAt;

    protected ChannelVerificationPayment() {}

    public ChannelVerificationPayment(UUID channelId, UUID userId, String plan, long amountPaise, String currency, String provider, String orderId, Instant now) {
        this.id = UUID.randomUUID(); this.channelId = channelId; this.userId = userId; this.plan = plan; this.amountPaise = amountPaise;
        this.currency = currency; this.provider = provider; this.providerOrderId = orderId; this.status = "AWAITING"; this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getChannelId() { return channelId; }
    public UUID getUserId() { return userId; }
    public String getPlan() { return plan; }
    public long getAmountPaise() { return amountPaise; }
    public String getCurrency() { return currency; }
    public String getProviderOrderId() { return providerOrderId; }
    public String getProviderPaymentId() { return providerPaymentId; }
    public String getStatus() { return status; }
    public UUID getRequestId() { return requestId; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getPaidAt() { return paidAt; }
    public boolean isAwaiting() { return "AWAITING".equals(status); }

    public void paid(String paymentId, Instant now) { this.providerPaymentId = paymentId; this.status = "PAID"; this.paidAt = now; }
    public void used(UUID requestId) { this.status = "USED"; this.requestId = requestId; }
    public void refundDue() { this.status = "REFUND_DUE"; }
}
