package com.exiwave.status;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.ContactRepository;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.identity.DeviceRepository;
import jakarta.validation.constraints.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Status updates. Visibility: the author's contacts (CONTACTS), an explicit list (SELECTED) or
 * contacts minus a list (CONTACTS_EXCEPT); blocked users in either direction are never an audience.
 * Content is opaque ciphertext (the client encrypts for the audience with its own protocol) and is
 * deleted at expiry. The server stores who viewed a status for the author only.
 */
@Service
public class StatusService implements AccountDataEraser {
    private final StatusRepositories.Posts posts;
    private final StatusRepositories.Audiences audiences;
    private final StatusRepositories.Views views;
    private final ContactRepository contacts;
    private final RelationshipQuery relationships;
    private final DeviceRepository devices;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final ExiWaveProperties props;
    private final Clock clock;

    public StatusService(StatusRepositories.Posts posts, StatusRepositories.Audiences audiences, StatusRepositories.Views views,
                         ContactRepository contacts, RelationshipQuery relationships, DeviceRepository devices, RateLimiter rateLimiter,
                         AuditService audit, ApplicationEventPublisher events, ExiWaveProperties props, Clock clock) {
        this.posts = posts;
        this.audiences = audiences;
        this.views = views;
        this.contacts = contacts;
        this.relationships = relationships;
        this.devices = devices;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.events = events;
        this.props = props;
        this.clock = clock;
    }

    public record CreateStatus(@NotBlank @Size(max = 32) @Pattern(regexp = "[a-z0-9-]+") String contentType, @NotBlank String ciphertext,
                               @NotNull @Pattern(regexp = "CONTACTS|SELECTED|CONTACTS_EXCEPT") String audience,
                               @Size(max = 500) List<UUID> audienceUserIds, @Min(60) @Max(86400) Integer ttlSeconds) {}
    public record StatusItem(UUID id, UUID authorId, String contentType, String ciphertext, Instant createdAt, Instant expiresAt, boolean viewed) {}
    public record OwnStatus(UUID id, String contentType, String audience, Instant createdAt, Instant expiresAt, int viewCount, List<UUID> viewers) {}

    @Transactional
    public OwnStatus create(AuthenticatedUser me, CreateStatus req) {
        rateLimiter.check("status:create:" + me.userId(), 50, Duration.ofDays(1));
        byte[] body;
        try { body = Base64.getDecoder().decode(req.ciphertext()); } catch (IllegalArgumentException e) { throw ApiException.badRequest("ciphertext must be base64."); }
        if (body.length > props.status().maxPayloadBytes()) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Status too large.");
        Instant now = clock.instant();
        Duration ttl = req.ttlSeconds() == null ? props.status().ttl() : Duration.ofSeconds(req.ttlSeconds());
        if (ttl.compareTo(props.status().ttl()) > 0) ttl = props.status().ttl();
        StatusPost p = posts.save(new StatusPost(me.userId(), req.contentType(), body, req.audience(), now, now.plus(ttl)));
        List<UUID> list = req.audienceUserIds() == null ? List.of() : req.audienceUserIds();
        if (!"CONTACTS".equals(req.audience())) {
            if (list.isEmpty() && "SELECTED".equals(req.audience())) throw ApiException.badRequest("Select at least one person.");
            for (UUID u : new LinkedHashSet<>(list)) audiences.save(new StatusAudience(p.getId(), u));
        }
        for (UUID viewer : resolveAudience(p)) {
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(viewer).forEach(d ->
                    events.publishEvent(new DomainEvents.RealtimeFrame(viewer, d.getId(), "status.new", Map.of("statusId", p.getId().toString(), "authorId", me.userId().toString()))));
        }
        audit.success(me.userId(), me.deviceId(), "STATUS_CREATED", "status", p.getId().toString());
        return own(p);
    }

    /** Everyone allowed to see a status: audience rule, minus blocks, minus people who aren't the author's contacts. */
    List<UUID> resolveAudience(StatusPost p) {
        List<UUID> contactIds = contacts.findByOwnerIdOrderByCreatedAtDesc(p.getAuthorId(), PageRequest.of(0, 5000)).getContent()
                .stream().map(c -> c.getContactUserId()).toList();
        Set<UUID> listed = new HashSet<>();
        audiences.findByStatusId(p.getId()).forEach(a -> listed.add(a.getUserId()));
        List<UUID> base = switch (p.getAudience()) {
            case "SELECTED" -> contactIds.stream().filter(listed::contains).toList();
            case "CONTACTS_EXCEPT" -> contactIds.stream().filter(u -> !listed.contains(u)).toList();
            default -> contactIds;
        };
        Set<UUID> blocked = relationships.blockedEitherDirectionAmong(p.getAuthorId(), base);
        return base.stream().filter(u -> !blocked.contains(u)).toList();
    }

    boolean canView(StatusPost p, UUID viewer) {
        if (p.getAuthorId().equals(viewer)) return true;
        if (!relationships.isContact(p.getAuthorId(), viewer)) return false;
        if (relationships.isBlockedEitherDirection(p.getAuthorId(), viewer)) return false;
        return switch (p.getAudience()) {
            case "SELECTED" -> audiences.existsByStatusIdAndUserId(p.getId(), viewer);
            case "CONTACTS_EXCEPT" -> !audiences.existsByStatusIdAndUserId(p.getId(), viewer);
            default -> true;
        };
    }

    @Transactional(readOnly = true)
    public List<OwnStatus> mine(AuthenticatedUser me) {
        return posts.activeByAuthor(me.userId(), clock.instant()).stream().map(this::own).toList();
    }

    /** Active statuses of my contacts that I am allowed to see. */
    @Transactional(readOnly = true)
    public List<StatusItem> feed(AuthenticatedUser me, int limit) {
        Instant now = clock.instant();
        List<UUID> myContacts = contacts.findByOwnerIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(0, 5000)).getContent()
                .stream().map(c -> c.getContactUserId()).toList();
        if (myContacts.isEmpty()) return List.of();
        List<StatusItem> out = new ArrayList<>();
        for (StatusPost p : posts.activeByAuthors(myContacts, now, PageRequest.of(0, Math.min(Math.max(limit, 1), 200) * 2))) {
            if (!canView(p, me.userId())) continue;
            out.add(new StatusItem(p.getId(), p.getAuthorId(), p.getContentType(), Base64.getEncoder().encodeToString(p.getCiphertext()),
                    p.getCreatedAt(), p.getExpiresAt(), views.existsById(new StatusView.Key(p.getId(), me.userId()))));
            if (out.size() >= limit) break;
        }
        return out;
    }

    @Transactional
    public StatusItem view(AuthenticatedUser me, UUID statusId) {
        StatusPost p = posts.findById(statusId).filter(x -> x.isVisible(clock.instant())).orElseThrow(() -> ApiException.notFound("Status"));
        if (!canView(p, me.userId())) throw ApiException.notFound("Status");
        if (!p.getAuthorId().equals(me.userId()) && !views.existsById(new StatusView.Key(statusId, me.userId()))) {
            views.save(new StatusView(statusId, me.userId(), clock.instant()));
        }
        return new StatusItem(p.getId(), p.getAuthorId(), p.getContentType(), Base64.getEncoder().encodeToString(p.getCiphertext()),
                p.getCreatedAt(), p.getExpiresAt(), true);
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID statusId) {
        StatusPost p = posts.findById(statusId).orElseThrow(() -> ApiException.notFound("Status"));
        if (!p.getAuthorId().equals(me.userId())) throw ApiException.notFound("Status");
        p.delete(clock.instant());
        posts.save(p);
    }

    @Transactional
    public int expire(int batch) {
        List<UUID> ids = posts.expiredIds(clock.instant(), PageRequest.of(0, batch));
        return ids.isEmpty() ? 0 : posts.deleteByIds(ids);
    }

    private OwnStatus own(StatusPost p) {
        List<StatusView> v = views.findByStatusId(p.getId());
        return new OwnStatus(p.getId(), p.getContentType(), p.getAudience(), p.getCreatedAt(), p.getExpiresAt(), v.size(),
                v.stream().map(StatusView::getViewerId).toList());
    }

    @Override
    public String domain() { return "status"; }

    @Override
    public void eraseUserData(UUID userId) {
        List<UUID> ids = posts.idsByAuthor(userId);
        if (!ids.isEmpty()) posts.deleteByIds(ids);
        views.deleteByViewer(userId);
    }
}
