package com.exiwave.stickers;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** One item in a user's My Stickers (24 Dec): an emoji sticker, a GIPHY GIF/sticker, or a picture sticker. */
@Entity
@Table(name = "user_sticker")
public class UserSticker {
    public enum Kind { EMOJI, GIF, IMAGE }

    @Id private UUID id;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(name = "sticker_key", nullable = false, length = 96) private String key;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10) private Kind kind;
    @Column(length = 64) private String emoji;
    @Column(name = "gif_json") private String gifJson;
    @Column(length = 40) private String mime;
    private Integer width;
    private Integer height;
    @Basic(fetch = FetchType.LAZY) private byte[] data;
    @Column(name = "size_bytes", nullable = false) private int sizeBytes;
    @Column(nullable = false) private boolean favourite;
    @Column(name = "created_by_me", nullable = false) private boolean createdByMe;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected UserSticker() {}

    public UserSticker(UUID userId, String key, Kind kind, Instant now) {
        this.id = UUID.randomUUID(); this.userId = userId; this.key = key; this.kind = kind; this.createdAt = now; this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getKey() { return key; }
    public Kind getKind() { return kind; }
    public String getEmoji() { return emoji; }
    public String getGifJson() { return gifJson; }
    public String getMime() { return mime; }
    public Integer getWidth() { return width; }
    public Integer getHeight() { return height; }
    public byte[] getData() { return data; }
    public int getSizeBytes() { return sizeBytes; }
    public boolean isFavourite() { return favourite; }
    public boolean isCreatedByMe() { return createdByMe; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    void emoji(String e) { this.emoji = e; }
    void gif(String json) { this.gifJson = json; }
    void image(String mime, byte[] data, Integer w, Integer h) { this.mime = mime; this.data = data; this.sizeBytes = data.length; this.width = w; this.height = h; }
    void flags(Boolean favourite, Boolean createdByMe, Instant now) {
        if (favourite != null) this.favourite = favourite;
        if (createdByMe != null) this.createdByMe = this.createdByMe || createdByMe;   // once made by me, stays made by me
        this.updatedAt = now;
    }
}
