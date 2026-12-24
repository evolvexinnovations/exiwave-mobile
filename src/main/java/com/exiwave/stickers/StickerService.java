package com.exiwave.stickers;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;

/**
 * 24 Dec (tester rows 35–38): My Stickers, shared by a user's phone and linked browsers. Items are keyed like the
 * phone's favourites: {@code emoji_<emoji>}, {@code sha_<32 hex>} (picture, hash of its bytes) and {@code gif_<GIPHY id>}.
 * Only the owner can list or read them; every change tells the owner's other devices ({@code stickers.updated}).
 */
@Service
public class StickerService implements AccountDataEraser {
    public static final int MAX_ITEMS = 300;
    public static final int MAX_IMAGE_BYTES = 512 * 1024;
    static final Set<String> IMAGE_TYPES = Set.of("image/webp", "image/png", "image/gif", "image/jpeg");
    static final Pattern EMOJI_KEY = Pattern.compile("emoji_.{1,48}");
    static final Pattern IMAGE_KEY = Pattern.compile("sha_[0-9a-f]{32}");
    static final Pattern GIF_KEY = Pattern.compile("gif_[A-Za-z0-9_-]{1,64}");

    public record GifRef(String id, String url, String previewUrl, String gifUrl, String gifMime, Integer width, Integer height, String title) {}
    public record StickerView(String key, UserSticker.Kind kind, String emoji, GifRef gif, String mime, Integer width, Integer height,
                              boolean favourite, boolean createdByMe, Instant createdAt, Instant updatedAt) {}
    public record StickerList(List<StickerView> items) {}
    public record PutRequest(UserSticker.Kind kind, String emoji, GifRef gif, Boolean favourite, Boolean createdByMe) {}
    public record Image(String mime, byte[] data, Instant updatedAt) {}

    private final UserStickerRepository stickers;
    private final DeviceRepository devices;
    private final ApplicationEventPublisher events;
    private final RateLimiter rateLimiter;
    private final ObjectMapper json;
    private final Clock clock;

    public StickerService(UserStickerRepository stickers, DeviceRepository devices, ApplicationEventPublisher events, RateLimiter rateLimiter, ObjectMapper json, Clock clock) {
        this.stickers = stickers; this.devices = devices; this.events = events; this.rateLimiter = rateLimiter; this.json = json; this.clock = clock;
    }

    @Transactional(readOnly = true)
    public StickerList list(AuthenticatedUser me) {
        return new StickerList(stickers.findByUserIdOrderByUpdatedAtDesc(me.userId()).stream().map(this::view).toList());
    }

    /** Save (or update) an emoji sticker or a GIF. */
    @Transactional
    public StickerView put(AuthenticatedUser me, String key, PutRequest r) {
        limit(me);
        if (r == null || r.kind() == null) throw ApiException.badRequest("Say what kind of sticker this is.");
        Instant now = clock.instant();
        UserSticker s = stickers.findByUserIdAndKey(me.userId(), key).orElse(null);
        switch (r.kind()) {
            case EMOJI -> {
                if (!EMOJI_KEY.matcher(key).matches()) throw ApiException.badRequest("This sticker id isn't valid.");
                String e = r.emoji() == null ? "" : r.emoji().trim();
                if (e.isEmpty() || e.length() > 48 || !key.equals("emoji_" + e)) throw ApiException.badRequest("The emoji doesn't match the sticker id.");
                if (s == null) s = create(me.userId(), key, UserSticker.Kind.EMOJI, now);
                s.emoji(e);
            }
            case GIF -> {
                if (!GIF_KEY.matcher(key).matches()) throw ApiException.badRequest("This sticker id isn't valid.");
                GifRef g = r.gif();
                if (g == null || !key.equals("gif_" + g.id())) throw ApiException.badRequest("The GIF doesn't match the sticker id.");
                for (String u : new String[]{g.url(), g.previewUrl(), g.gifUrl()}) if (u != null && (!u.startsWith("https://") || u.length() > 1000)) throw ApiException.badRequest("GIF links must be https.");
                if (g.previewUrl() == null) throw ApiException.badRequest("The GIF needs a preview.");
                if (s == null) s = create(me.userId(), key, UserSticker.Kind.GIF, now);
                try { s.gif(json.writeValueAsString(new GifRef(g.id(), g.url(), g.previewUrl(), g.gifUrl(), g.gifMime(), g.width(), g.height(), cut(g.title(), 200)))); }
                catch (Exception e) { throw ApiException.badRequest("The GIF couldn't be saved."); }
            }
            case IMAGE -> throw ApiException.badRequest("Upload picture stickers to …/image.");
        }
        s.flags(r.favourite(), r.createdByMe(), now);
        StickerView v = view(stickers.save(s));
        notifyOthers(me, key, false);
        return v;
    }

    /** Save (or update the flags of) a picture sticker. The key must be the hash of the bytes. */
    @Transactional
    public StickerView putImage(AuthenticatedUser me, String key, String mime, byte[] data, Integer width, Integer height, Boolean favourite, Boolean createdByMe) {
        limit(me);
        if (!IMAGE_KEY.matcher(key).matches()) throw ApiException.badRequest("This sticker id isn't valid.");
        String ct = mime == null ? "" : mime.toLowerCase(Locale.ROOT).trim();
        if (!IMAGE_TYPES.contains(ct) || !looksLike(ct, data)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Stickers must be WebP, PNG, GIF or JPEG pictures.");
        if (data.length == 0) throw ApiException.badRequest("The picture is empty.");
        if (data.length > MAX_IMAGE_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Stickers must be under 512 KB.");
        if (!key.equals(keyFor(data))) throw ApiException.badRequest("The sticker id doesn't match the picture.");
        Instant now = clock.instant();
        UserSticker s = stickers.findByUserIdAndKey(me.userId(), key).orElse(null);
        if (s == null) { s = create(me.userId(), key, UserSticker.Kind.IMAGE, now); s.image(ct, data, clampDim(width), clampDim(height)); }
        s.flags(favourite, createdByMe, now);
        StickerView v = view(stickers.save(s));
        notifyOthers(me, key, false);
        return v;
    }

    @Transactional
    public StickerView setFavourite(AuthenticatedUser me, String key, boolean favourite) {
        limit(me);
        UserSticker s = stickers.findByUserIdAndKey(me.userId(), key).orElseThrow(() -> ApiException.notFound("Sticker"));
        s.flags(favourite, null, clock.instant());
        StickerView v = view(s);
        notifyOthers(me, key, false);
        return v;
    }

    @Transactional
    public void delete(AuthenticatedUser me, String key) {
        limit(me);
        stickers.findByUserIdAndKey(me.userId(), key).ifPresent(s -> { stickers.delete(s); notifyOthers(me, key, true); });
    }

    @Transactional(readOnly = true)
    public Image image(AuthenticatedUser me, String key) {
        UserSticker s = stickers.findByUserIdAndKey(me.userId(), key).orElseThrow(() -> ApiException.notFound("Sticker"));
        if (s.getKind() != UserSticker.Kind.IMAGE || s.getData() == null) throw ApiException.notFound("Sticker");
        return new Image(s.getMime(), s.getData(), s.getUpdatedAt());
    }

    @Override public String domain() { return "stickers"; }
    @Override @Transactional public void eraseUserData(UUID userId) { stickers.deleteAllForUser(userId); }

    // ------------------------------------------------------------------ helpers

    private UserSticker create(UUID userId, String key, UserSticker.Kind kind, Instant now) {
        if (stickers.countByUserId(userId) >= MAX_ITEMS) throw new ApiException(ErrorCode.QUOTA_EXCEEDED, "My Stickers is full (" + MAX_ITEMS + "). Delete some first.");
        return new UserSticker(userId, key, kind, now);
    }

    private void limit(AuthenticatedUser me) { rateLimiter.check("stickers:" + me.userId(), 120, Duration.ofMinutes(1)); }

    private void notifyOthers(AuthenticatedUser me, String key, boolean deleted) {
        Map<String, Object> payload = Map.of("key", key, "deleted", deleted);
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId())) {
            if (!d.getId().equals(me.deviceId())) events.publishEvent(new DomainEvents.RealtimeFrame(me.userId(), d.getId(), "stickers.updated", payload));
        }
    }

    StickerView view(UserSticker s) {
        GifRef g = null;
        if (s.getGifJson() != null) { try { g = json.readValue(s.getGifJson(), GifRef.class); } catch (Exception ignored) { /* unreadable: shown without a picture */ } }
        return new StickerView(s.getKey(), s.getKind(), s.getEmoji(), g, s.getMime(), s.getWidth(), s.getHeight(), s.isFavourite(), s.isCreatedByMe(), s.getCreatedAt(), s.getUpdatedAt());
    }

    /** Same id as the phone: "sha_" + the first 16 bytes of SHA-512 of the file, in hex. */
    public static String keyFor(byte[] data) {
        try {
            byte[] h = java.security.MessageDigest.getInstance("SHA-512").digest(data);
            StringBuilder sb = new StringBuilder("sha_");
            for (int i = 0; i < 16; i++) sb.append(String.format("%02x", h[i]));
            return sb.toString();
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    static boolean looksLike(String mime, byte[] d) {
        if (d.length < 12) return false;
        return switch (mime) {
            case "image/png" -> (d[0] & 0xff) == 0x89 && d[1] == 'P' && d[2] == 'N' && d[3] == 'G';
            case "image/gif" -> d[0] == 'G' && d[1] == 'I' && d[2] == 'F';
            case "image/jpeg" -> (d[0] & 0xff) == 0xFF && (d[1] & 0xff) == 0xD8;
            case "image/webp" -> d[0] == 'R' && d[1] == 'I' && d[2] == 'F' && d[3] == 'F' && d[8] == 'W' && d[9] == 'E' && d[10] == 'B' && d[11] == 'P';
            default -> false;
        };
    }
    private static Integer clampDim(Integer v) { return v == null ? null : Math.max(1, Math.min(4096, v)); }
    private static String cut(String s, int n) { return s == null ? null : s.length() > n ? s.substring(0, n) : s; }
}
