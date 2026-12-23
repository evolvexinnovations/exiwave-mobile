package com.exiwave.abuse;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "abuse_report")
public class AbuseReport {
    @Id private UUID id;
    @Column(name = "reporter_id", nullable = false) private UUID reporterId;
    @Column(name = "reported_user_id") private UUID reportedUserId;
    @Column(name = "group_id") private UUID groupId;
    @Column(name = "status_id") private UUID statusId;
    @Column(name = "channel_id") private UUID channelId;
    /** 23 Dec: a circle (community) report. */
    @Column(name = "community_id") private UUID communityId;
    @Column(nullable = false, length = 24) private String category;
    @Column(nullable = false, length = 500) private String note = "";
    @Column(nullable = false, length = 12) private String state = "OPEN";
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected AbuseReport() {}
    public AbuseReport(UUID reporterId, UUID reportedUserId, UUID groupId, UUID statusId, String category, String note, Instant now) {
        this.id = UUID.randomUUID(); this.reporterId = reporterId; this.reportedUserId = reportedUserId; this.groupId = groupId; this.statusId = statusId;
        this.category = category; this.note = note == null ? "" : note; this.createdAt = now;
    }
    public UUID getId() { return id; }
    public UUID getReporterId() { return reporterId; }
    public UUID getReportedUserId() { return reportedUserId; }
    public UUID getGroupId() { return groupId; }
    public UUID getStatusId() { return statusId; }
    public UUID getChannelId() { return channelId; }
    public void setChannelId(UUID channelId) { this.channelId = channelId; }
    public UUID getCommunityId() { return communityId; }
    public void setCommunityId(UUID communityId) { this.communityId = communityId; }
    public String getCategory() { return category; }
    public String getNote() { return note; }
    public String getState() { return state; }
    public Instant getCreatedAt() { return createdAt; }
    public void setState(String state) { this.state = state; }
}
