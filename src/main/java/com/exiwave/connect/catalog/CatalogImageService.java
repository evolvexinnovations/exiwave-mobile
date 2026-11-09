package com.exiwave.connect.catalog;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.ConnectProperties;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Product photos uploaded from the console. The file's own bytes decide its type (JPEG, PNG or WebP only — never what the
 * browser claims), photos are capped in size and number per organization, and each gets a public address on the API so the
 * apps can show it. Only this organization's own photos can be put on its catalog items.
 */
@Service
public class CatalogImageService {
    public static final int MAX_BYTES = 2 * 1024 * 1024;
    public static final int MAX_PER_ORG = 2000;
    static final String PATH = "/api/v1/public/catalog/images/";

    private final JdbcTemplate jdbc;
    private final ConnectAccess access;
    private final ConnectProperties props;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final Clock clock;

    public CatalogImageService(JdbcTemplate jdbc, ConnectAccess access, ConnectProperties props, RateLimiter rateLimiter, AuditService audit, Clock clock) {
        this.jdbc = jdbc;
        this.access = access;
        this.props = props;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.clock = clock;
    }

    public record Uploaded(UUID id, String url, String contentType, int sizeBytes) {}
    public record Image(String contentType, byte[] data) {}

    @Transactional
    public Uploaded upload(AuthenticatedUser me, UUID orgId, byte[] data) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        rateLimiter.check("catalog:image:" + me.userId(), 120, Duration.ofHours(1));
        if (data == null || data.length == 0) throw new ApiException(ErrorCode.VALIDATION_FAILED, "Choose a photo to upload.");
        if (data.length > MAX_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Photos must be under 2 MB.");
        String type = sniff(data);
        if (type == null) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Use a JPG, PNG or WebP photo.");
        Integer count = jdbc.queryForObject("select count(*) from catalog_image where org_id = ?", Integer.class, ctx.orgId());
        if (count != null && count >= MAX_PER_ORG) throw new ApiException(ErrorCode.QUOTA_EXCEEDED, "This organization has reached " + MAX_PER_ORG + " photos.");
        UUID id = UUID.randomUUID();
        jdbc.update("insert into catalog_image (id, org_id, content_type, size_bytes, data, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?)",
                id, ctx.orgId(), type, data.length, data, me.userId(), java.sql.Timestamp.from(clock.instant()));
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "CATALOG_IMAGE_UPLOADED", "catalog_image", id.toString(), "SUCCESS", type + " " + data.length);
        return new Uploaded(id, urlOf(id), type, data.length);
    }

    @Transactional(readOnly = true)
    public Optional<Image> get(UUID id) {
        List<Image> r = jdbc.query("select content_type, data from catalog_image where id = ?", (rs, i) -> new Image(rs.getString(1), rs.getBytes(2)), id);
        return r.stream().findFirst();
    }

    /** The image id when {@code url} is one of OUR photo addresses (whoever uploaded it), otherwise empty. */
    public Optional<UUID> ownImageId(String url) {
        if (url == null) return Optional.empty();
        Matcher m = Pattern.compile("^" + Pattern.quote(base() + PATH) + "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$").matcher(url.trim());
        return m.matches() ? Optional.of(UUID.fromString(m.group(1))) : Optional.empty();
    }

    /** Does this organization own the photo? (An item can't borrow another business's uploads.) */
    public boolean belongsTo(UUID imageId, UUID orgId) {
        Integer n = jdbc.queryForObject("select count(*) from catalog_image where id = ? and org_id = ?", Integer.class, imageId, orgId);
        return n != null && n > 0;
    }

    public String urlOf(UUID id) { return base() + PATH + id; }

    private String base() { return props.publicBaseUrl().replaceAll("/+$", ""); }

    /** JPEG, PNG or WebP by magic bytes; anything else (SVG, HTML, GIF…) is refused. */
    public static String sniff(byte[] d) {
        if (d.length >= 3 && (d[0] & 0xFF) == 0xFF && (d[1] & 0xFF) == 0xD8 && (d[2] & 0xFF) == 0xFF) return "image/jpeg";
        if (d.length >= 8 && (d[0] & 0xFF) == 0x89 && d[1] == 'P' && d[2] == 'N' && d[3] == 'G' && d[4] == 0x0D && d[5] == 0x0A && d[6] == 0x1A && d[7] == 0x0A) return "image/png";
        if (d.length >= 12 && d[0] == 'R' && d[1] == 'I' && d[2] == 'F' && d[3] == 'F' && d[8] == 'W' && d[9] == 'E' && d[10] == 'B' && d[11] == 'P') return "image/webp";
        return null;
    }
}
