package com.exiwave.connect.catalog;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.ConnectProperties;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.integration.IntegrationGateway;
import com.exiwave.connect.support.Json;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.validation.constraints.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Milestone 5: imports a business's catalog from its own system through an HTTP connector and a field mapping.
 * A sync only touches the items that came from that source: new ids are created (as the source's publish setting
 * says), known ids are updated, ids that disappeared are HIDDEN (never deleted, so links in old chats stay
 * explainable). Manually created items are never overwritten. A SANDBOX connector can be previewed but not
 * imported — simulated data never reaches customers.
 */
@Service
public class CatalogSyncService {
    private static final Logger log = LoggerFactory.getLogger(CatalogSyncService.class);
    public static final int MAX_SOURCES_PER_ORG = 10;

    public record SaveSource(@NotBlank @Size(max = 80) String name, @NotNull UUID connectorId, @Size(max = 300) String path, @Size(max = 120) String itemsPath,
                             @NotNull Map<String, Object> mapping, @Pattern(regexp = "PRODUCT|SERVICE") String itemType, @Pattern(regexp = "DRAFT|PUBLISHED") String publish,
                             @Min(15) @Max(10080) Integer intervalMinutes, @Pattern(regexp = "ACTIVE|PAUSED") String status) {}
    public record SourceView(UUID id, String name, UUID connectorId, String connectorName, String connectorMode, String path, String itemsPath, Map<String, Object> mapping,
                             String itemType, String publish, Integer intervalMinutes, Instant nextSyncAt, String status, Instant lastSyncAt, String lastOutcome,
                             String lastSummary, long itemCount, Instant createdAt, Instant updatedAt) {}
    public record SyncResult(String outcome, boolean simulated, int fetched, int created, int updated, int hidden, int skipped, List<String> warnings,
                             List<CatalogMapper.Mapped> preview) {}

    private final ConnectAccess access;
    private final ConnectRepositories.CatalogSources sources;
    private final ConnectRepositories.CatalogItems items;
    private final ConnectRepositories.Connectors connectors;
    private final ConnectRepositories.Organizations orgs;
    private final IntegrationGateway gateway;
    private final AuditService audit;
    private final ConnectProperties props;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final MeterRegistry metrics;

    public CatalogSyncService(ConnectAccess access, ConnectRepositories.CatalogSources sources, ConnectRepositories.CatalogItems items,
                              ConnectRepositories.Connectors connectors, ConnectRepositories.Organizations orgs, IntegrationGateway gateway, AuditService audit,
                              ConnectProperties props, PlatformTransactionManager txm, Clock clock, MeterRegistry metrics) {
        this.access = access;
        this.sources = sources;
        this.items = items;
        this.connectors = connectors;
        this.orgs = orgs;
        this.gateway = gateway;
        this.audit = audit;
        this.props = props;
        this.tx = new TransactionTemplate(txm);
        this.clock = clock;
        this.metrics = metrics;
    }

    // ------------------------------------------------------------------ CRUD

    @Transactional(readOnly = true)
    public List<SourceView> list(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_VIEW);
        return sources.findByOrgIdOrderByName(ctx.orgId()).stream().map(this::view).toList();
    }

    @Transactional
    public SourceView create(AuthenticatedUser me, UUID orgId, SaveSource req) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        if (sources.countByOrgId(ctx.orgId()) >= MAX_SOURCES_PER_ORG) throw new ApiException(ErrorCode.QUOTA_EXCEEDED, "At most " + MAX_SOURCES_PER_ORG + " catalog sources per organization.");
        Instant now = clock.instant();
        CatalogSource s = CatalogSource.create().setOrgId(ctx.orgId()).setCreatedBy(me.userId()).setCreatedAt(now);
        apply(ctx, s, req, now);
        sources.save(s);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CATALOG_SOURCE_CREATED", "catalog_source", s.getId().toString(), "SUCCESS", s.getName());
        return view(s);
    }

    @Transactional
    public SourceView update(AuthenticatedUser me, UUID orgId, UUID id, SaveSource req) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        CatalogSource s = load(ctx, id);
        apply(ctx, s, req, clock.instant());
        sources.save(s);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CATALOG_SOURCE_UPDATED", "catalog_source", id.toString(), "SUCCESS", s.getName());
        return view(s);
    }

    /** Removes the source; its items stay as ordinary (manual) items, hidden, so nothing customers saw silently changes. */
    @Transactional
    public void delete(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        CatalogSource s = load(ctx, id);
        Instant now = clock.instant();
        for (CatalogItem i : items.findBySourceId(s.getId())) { i.setSourceId(null).setStatus(CatalogStatus.HIDDEN).setUpdatedAt(now); items.save(i); }
        sources.delete(s);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CATALOG_SOURCE_DELETED", "catalog_source", id.toString(), "SUCCESS", s.getName());
    }

    private void apply(OrgContext ctx, CatalogSource s, SaveSource req, Instant now) {
        Connector c = connectors.findByIdAndOrgId(req.connectorId(), ctx.orgId()).orElseThrow(() -> ApiException.notFound("Connector"));
        if (c.getType() != ConnectorType.HTTP_API && c.getType() != ConnectorType.SANDBOX)
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Use an HTTP API connector (or a sandbox connector to try a mapping).");
        String path = req.path() == null ? "" : req.path().trim();
        if (path.contains("://") || path.startsWith("//")) throw new ApiException(ErrorCode.VALIDATION_FAILED, "The path is relative to the connector's URL, e.g. /products.");
        List<String> errs = CatalogMapper.checkMapping(req.mapping(), req.itemsPath());
        if (!errs.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED, String.join(" ", errs));
        s.setName(req.name().trim()).setConnectorId(c.getId()).setPath(path).setItemsPath(req.itemsPath() == null ? "" : req.itemsPath().trim())
                .setMapping(Json.write(req.mapping())).setItemType(req.itemType() == null ? "PRODUCT" : req.itemType())
                .setPublish(req.publish() == null ? "DRAFT" : req.publish()).setIntervalMinutes(req.intervalMinutes())
                .setStatus(req.status() == null ? "ACTIVE" : req.status()).setUpdatedAt(now);
        s.setNextSyncAt(s.getIntervalMinutes() == null || !"ACTIVE".equals(s.getStatus()) ? null : now.plus(Duration.ofMinutes(s.getIntervalMinutes())));
    }

    // ------------------------------------------------------------------ preview / sync

    /** Fetches and maps without saving anything (works with sandbox connectors; results are labelled simulated). */
    public SyncResult preview(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        CatalogSource s = load(ctx, id);
        Fetch f = fetch(s, ctx.org());
        if (f.error != null) return new SyncResult("FAILED", f.simulated, 0, 0, 0, 0, 0, List.of(f.error), List.of());
        CatalogMapper.Result r = CatalogMapper.map(f.body, s.getItemsPath(), Json.map(s.getMapping()), ctx.org().getAllowedLinkDomains());
        return new SyncResult(r.warnings().isEmpty() ? "SUCCESS" : "PARTIAL", f.simulated, r.items().size() + r.skipped(), 0, 0, 0, r.skipped(), r.warnings(),
                r.items().subList(0, Math.min(10, r.items().size())));
    }

    public SyncResult syncNow(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        CatalogSource s = load(ctx, id);
        SyncResult r = sync(s.getId());
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "CATALOG_SYNCED", "catalog_source", id.toString(), "FAILED".equals(r.outcome()) ? "FAILURE" : "SUCCESS",
                r.created() + " new, " + r.updated() + " updated, " + r.hidden() + " hidden");
        return r;
    }

    /** Automatic syncs: due sources, a few at a time, claimed with SKIP LOCKED so instances share the work. */
    @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT50S")
    public void syncDue() {
        if (!props.engine().enabled()) return;
        try {
            List<UUID> due = tx.execute(st -> {
                Instant now = clock.instant();
                List<UUID> ids = sources.claimDue(now);
                for (UUID id : ids) sources.findById(id).ifPresent(s -> { s.setNextSyncAt(now.plus(Duration.ofMinutes(s.getIntervalMinutes() == null ? 60 : s.getIntervalMinutes()))); sources.save(s); });
                return ids;
            });
            if (due != null) for (UUID id : due) sync(id);
        } catch (RuntimeException e) {
            log.warn("catalog sync loop failed: {}", e.toString());
        }
    }

    /** The HTTP call happens outside any transaction; the upsert runs in one. */
    SyncResult sync(UUID sourceId) {
        CatalogSource s = sources.findById(sourceId).orElseThrow(() -> ApiException.notFound("Catalog source"));
        Organization org = orgs.findById(s.getOrgId()).orElseThrow();
        Fetch f = fetch(s, org);
        if (f.simulated) return record(sourceId, new SyncResult("FAILED", true, 0, 0, 0, 0, 0,
                List.of("This source uses a sandbox connector: preview works, but simulated items are never imported. Switch the connector to your live system."), List.of()));
        if (f.error != null) return record(sourceId, new SyncResult("FAILED", false, 0, 0, 0, 0, 0, List.of(f.error), List.of()));
        CatalogMapper.Result r = CatalogMapper.map(f.body, s.getItemsPath(), Json.map(s.getMapping()), org.getAllowedLinkDomains());
        if (r.items().isEmpty() && !r.warnings().isEmpty() && r.skipped() == 0)
            return record(sourceId, new SyncResult("FAILED", false, 0, 0, 0, 0, 0, r.warnings(), List.of())); // shape problem: don't hide everything
        SyncResult out = tx.execute(st -> upsert(sources.findById(sourceId).orElseThrow(), r));
        metrics.counter("exiwave.connect.catalog.sync", "outcome", out.outcome()).increment();
        return record(sourceId, out);
    }

    private SyncResult upsert(CatalogSource s, CatalogMapper.Result r) {
        Instant now = clock.instant();
        CatalogStatus newStatus = "PUBLISHED".equals(s.getPublish()) ? CatalogStatus.PUBLISHED : CatalogStatus.DRAFT;
        CatalogItemType type = "SERVICE".equals(s.getItemType()) ? CatalogItemType.SERVICE : CatalogItemType.PRODUCT;
        Map<String, CatalogItem> mine = new HashMap<>();
        for (CatalogItem i : items.findBySourceId(s.getId())) if (i.getExternalId() != null) mine.put(i.getExternalId(), i);
        List<String> warnings = new ArrayList<>(r.warnings());
        int created = 0, updated = 0, hidden = 0, skipped = r.skipped();
        Set<String> present = new HashSet<>();
        for (CatalogMapper.Mapped m : r.items()) {
            CatalogItem i = mine.get(m.externalId());
            if (i == null) {
                Optional<CatalogItem> other = items.findByOrgIdAndExternalId(s.getOrgId(), m.externalId());
                if (other.isPresent()) { skipped++; if (warnings.size() < 50) warnings.add(m.externalId() + ": an item with this id already exists (created by hand or by another source); left unchanged."); continue; }
                i = CatalogItem.create().setOrgId(s.getOrgId()).setSourceId(s.getId()).setExternalId(m.externalId()).setType(type).setStatus(newStatus).setCreatedAt(now);
                created++;
            } else {
                if (i.getStatus() == CatalogStatus.HIDDEN) i.setStatus(newStatus); // back in the feed
                updated++;
            }
            present.add(m.externalId());
            i.setName(m.name()).setDescription(m.description()).setCategory(m.category()).setPrice(m.priceMinor(), m.currency()).setUrl(m.url())
                    .setImageUrl(m.imageUrl()).setAvailability(m.availability()).setActionType(m.url() != null ? "OPEN_URL" : "SHOW_DETAILS").setUpdatedAt(now);
            items.save(i);
        }
        if (!r.truncated()) {
            for (CatalogItem i : mine.values()) {
                if (!present.contains(i.getExternalId()) && i.getStatus() != CatalogStatus.HIDDEN) { i.setStatus(CatalogStatus.HIDDEN).setUpdatedAt(now); items.save(i); hidden++; }
            }
        }
        String outcome = warnings.isEmpty() && skipped == 0 ? "SUCCESS" : "PARTIAL";
        return new SyncResult(outcome, false, r.items().size() + r.skipped(), created, updated, hidden, skipped, warnings, List.of());
    }

    private SyncResult record(UUID sourceId, SyncResult r) {
        String summary = r.created() + " new, " + r.updated() + " updated, " + r.hidden() + " hidden, " + r.skipped() + " skipped"
                + (r.warnings().isEmpty() ? "" : ". " + String.join(" ", r.warnings().subList(0, Math.min(3, r.warnings().size()))));
        tx.executeWithoutResult(st -> sources.findById(sourceId).ifPresent(s -> { s.recordSync(clock.instant(), r.outcome(), summary.length() > 1000 ? summary.substring(0, 1000) : summary); sources.save(s); }));
        return r;
    }

    private record Fetch(Object body, boolean simulated, String error) {}

    private Fetch fetch(CatalogSource s, Organization org) {
        if (org.getStatus() != OrgStatus.ACTIVE) return new Fetch(null, false, "The organization is not active.");
        Connector c = connectors.findById(s.getConnectorId()).orElse(null);
        if (c == null) return new Fetch(null, false, "The connector was deleted.");
        IntegrationGateway.CallResult r = gateway.http(c, "GET", s.getPath(), Map.of("Accept", "application/json"), null, null, null, "CATALOG_SYNC", 1);
        if (!r.ok()) return new Fetch(null, r.simulated(), "The catalog request failed: " + (r.error() != null ? r.error() : r.outcome() + (r.status() == null ? "" : " " + r.status())));
        return new Fetch(r.body(), r.simulated(), null);
    }

    private CatalogSource load(OrgContext ctx, UUID id) {
        return sources.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Catalog source"));
    }

    private SourceView view(CatalogSource s) {
        Connector c = connectors.findById(s.getConnectorId()).orElse(null);
        long count = items.findBySourceId(s.getId()).stream().filter(i -> i.getStatus() != CatalogStatus.HIDDEN).count();
        return new SourceView(s.getId(), s.getName(), s.getConnectorId(), c == null ? null : c.getName(), c == null ? null : (c.getType() == ConnectorType.SANDBOX ? "SANDBOX" : c.getMode().name()),
                s.getPath(), s.getItemsPath(), Json.map(s.getMapping()), s.getItemType(), s.getPublish(), s.getIntervalMinutes(), s.getNextSyncAt(), s.getStatus(),
                s.getLastSyncAt(), s.getLastOutcome(), s.getLastSummary(), count, s.getCreatedAt(), s.getUpdatedAt());
    }
}
