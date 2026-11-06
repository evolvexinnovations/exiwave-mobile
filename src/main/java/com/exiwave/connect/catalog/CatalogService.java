package com.exiwave.connect.catalog;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.CatalogItem;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.support.LinkPolicy;
import com.exiwave.connect.web.ConnectDtos.CatalogItemView;
import com.exiwave.connect.web.ConnectDtos.SaveCatalogItem;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * Catalog of products, services and actions an organization exposes through ExiWave. ExiWave is not the inventory
 * or price authority: {@code externalId} points at the system that is; prices shown here are display values only.
 */
@Service
public class CatalogService {
    public static final int MAX_ITEMS_PER_ORG = 5000;

    private final ConnectRepositories.CatalogItems items;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Services services;
    private final ConnectAccess access;
    private final AuditService audit;
    private final Clock clock;
    private final CatalogImageService images;

    public CatalogService(ConnectRepositories.CatalogItems items, ConnectRepositories.Workflows workflows, ConnectRepositories.Services services,
                          ConnectAccess access, AuditService audit, Clock clock, CatalogImageService images) {
        this.images = images;
        this.items = items;
        this.workflows = workflows;
        this.services = services;
        this.access = access;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public PageResponse<CatalogItemView> list(AuthenticatedUser me, UUID orgId, String q, CatalogItemType type, String category, CatalogStatus status, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_VIEW);
        Page<CatalogItem> p = items.findAll((r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            ps.add(cb.equal(r.get("orgId"), ctx.orgId()));
            if (q != null && !q.isBlank()) {
                String like = "%" + q.trim().toLowerCase(Locale.ROOT).replace("%", "") + "%";
                ps.add(cb.or(cb.like(cb.lower(r.get("name")), like), cb.like(cb.lower(r.get("externalId")), like)));
            }
            if (type != null) ps.add(cb.equal(r.get("type"), type));
            if (category != null && !category.isBlank()) ps.add(cb.equal(cb.lower(r.get("category")), category.trim().toLowerCase(Locale.ROOT)));
            if (status != null) ps.add(cb.equal(r.get("status"), status));
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by("displayOrder").and(Sort.by("name"))));
        return new PageResponse<>(p.getContent().stream().map(CatalogService::view).toList(), p.getNumber(), p.getSize(), p.getTotalElements(), p.getTotalPages(), p.hasNext());
    }

    @Transactional(readOnly = true)
    public CatalogItemView get(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_VIEW);
        return view(load(ctx, id));
    }

    @Transactional
    public CatalogItemView create(AuthenticatedUser me, UUID orgId, SaveCatalogItem req) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        if (items.countByOrgId(ctx.orgId()) >= MAX_ITEMS_PER_ORG) throw new ApiException(ErrorCode.QUOTA_EXCEEDED, "An organization can have at most " + MAX_ITEMS_PER_ORG + " catalog items.");
        Instant now = clock.instant();
        CatalogItem it = CatalogItem.create().setOrgId(ctx.orgId()).setCreatedBy(me.userId()).setCreatedAt(now).setStatus(CatalogStatus.DRAFT);
        apply(ctx, it, req);
        it.setUpdatedAt(now);
        items.save(it);
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "CATALOG_ITEM_CREATED", "catalog_item", it.getId().toString(), "SUCCESS", it.getName());
        return view(it);
    }

    @Transactional
    public CatalogItemView update(AuthenticatedUser me, UUID orgId, UUID id, SaveCatalogItem req) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        CatalogItem it = load(ctx, id);
        if (req.expectedVersion() != null && req.expectedVersion() != it.getVersion()) throw ApiException.conflict("This item was changed by someone else. Reload and try again.");
        apply(ctx, it, req);
        it.setUpdatedAt(clock.instant());
        items.save(it);
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "CATALOG_ITEM_UPDATED", "catalog_item", id.toString(), "SUCCESS", null);
        return view(it);
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.SERVICE_MANAGE);
        CatalogItem it = load(ctx, id);
        items.delete(it);
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "CATALOG_ITEM_DELETED", "catalog_item", id.toString(), "SUCCESS", it.getName());
    }

    private void apply(OrgContext ctx, CatalogItem it, SaveCatalogItem req) {
        List<String> domains = ctx.org().getAllowedLinkDomains();
        String action = req.actionType() == null ? "NONE" : req.actionType();
        String url = LinkPolicy.requireAllowed(req.url(), domains, "Link URL");
        // A photo uploaded here is allowed (when it is this organization's); any other image address must be on an allowed domain.
        String image = images.ownImageId(req.imageUrl())
                .map(id -> { if (!images.belongsTo(id, ctx.orgId())) throw ApiException.badRequest("That photo belongs to another organization. Upload it again here."); return req.imageUrl().trim(); })
                .orElseGet(() -> LinkPolicy.requireAllowed(req.imageUrl(), domains, "Image URL"));
        if ("OPEN_URL".equals(action) && url == null) throw ApiException.badRequest("An 'Open link' item needs a URL.");
        if (req.type() == CatalogItemType.LINK && url == null) throw ApiException.badRequest("A link item needs a URL.");
        if ((req.priceMinor() == null) != (req.currency() == null)) throw ApiException.badRequest("Price and currency go together.");
        if ("START_WORKFLOW".equals(action) && req.workflowId() == null) throw ApiException.badRequest("A 'Start workflow' item needs a workflow.");
        if (req.workflowId() != null && workflows.findById(req.workflowId()).filter(w -> w.getOrgId().equals(ctx.orgId())).isEmpty())
            throw ApiException.notFound("Workflow");
        if (req.serviceId() != null && services.findById(req.serviceId()).filter(s -> s.getOrgId().equals(ctx.orgId())).isEmpty())
            throw ApiException.notFound("Service");
        String ext = req.externalId() == null || req.externalId().isBlank() ? null : req.externalId().trim();
        if (ext != null && items.existsByOrgIdAndExternalIdAndIdNot(ctx.orgId(), ext, it.getId()))
            throw new ApiException(ErrorCode.DUPLICATE_RESOURCE, "Another item already uses external id " + ext + ".");
        it.setType(req.type()).setName(req.name().trim()).setDescription(trim(req.description())).setCategory(trim(req.category()))
                .setImageUrl(image).setUrl(url).setActionType(action).setExternalId(ext)
                .setDisplayOrder(req.displayOrder() == null ? it.getDisplayOrder() : req.displayOrder())
                .setAvailability(req.availability() == null ? Availability.AVAILABLE : req.availability())
                .setPrice(req.priceMinor(), req.currency()).setWorkflowId(req.workflowId()).setServiceId(req.serviceId())
                .setLocalized(req.localized() == null ? it.getLocalized() : Json.write(req.localized(), 12000, "Translations"));
        if (req.status() != null) it.setStatus(req.status());
    }

    private CatalogItem load(OrgContext ctx, UUID id) {
        return items.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Catalog item"));
    }

    static CatalogItemView view(CatalogItem i) {
        return new CatalogItemView(i.getId(), i.getOrgId(), i.getType(), i.getName(), i.getDescription(), i.getCategory(), i.getImageUrl(), i.getDisplayOrder(),
                i.getAvailability(), i.getPriceMinor(), i.getCurrency(), i.getExternalId(), i.getActionType(), i.getUrl(), i.getWorkflowId(), i.getServiceId(),
                Json.map(i.getLocalized()), i.getStatus(), i.getCreatedAt(), i.getUpdatedAt(), i.getVersion(), i.getSourceId());
    }

    private static String trim(String s) { return s == null ? "" : s.trim(); }

    public static final java.util.Set<String> ZERO_DECIMAL = java.util.Set.of("JPY", "KRW", "VND", "IDR", "CLP", "ISK", "UGX", "XAF", "XOF");

    /** What a customer sees of an item in the business chat (no internal fields). */
    public static Map<String, Object> customerItem(CatalogItem i) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", i.getId().toString());
        m.put("name", i.getName());
        if (!i.getDescription().isBlank()) m.put("description", i.getDescription());
        if (!i.getCategory().isBlank()) m.put("category", i.getCategory());
        m.put("type", i.getType().name());
        m.put("availability", i.getAvailability().name());
        if (i.getPriceMinor() != null && i.getCurrency() != null) {
            int digits = ZERO_DECIMAL.contains(i.getCurrency()) ? 0 : 2;
            m.put("price", new java.math.BigDecimal(i.getPriceMinor()).movePointLeft(digits).setScale(digits, java.math.RoundingMode.UNNECESSARY).toPlainString());
            m.put("priceMinor", i.getPriceMinor());
            m.put("currency", i.getCurrency());
        }
        if (i.getImageUrl() != null) m.put("imageUrl", i.getImageUrl());
        if (i.getUrl() != null) m.put("url", i.getUrl());
        if (i.getExternalId() != null) m.put("externalId", i.getExternalId());
        m.put("action", i.getActionType());
        if (i.getWorkflowId() != null) m.put("workflowId", i.getWorkflowId().toString());
        return m;
    }

    /** Published items for the chat: optional category (case-insensitive) and type (PRODUCT, SERVICE, … or ANY). */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> published(UUID orgId, String category, String type, int limit) {
        return items.findAll((r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> ps = new ArrayList<>();
            ps.add(cb.equal(r.get("orgId"), orgId));
            ps.add(cb.equal(r.get("status"), CatalogStatus.PUBLISHED));
            if (category != null && !category.isBlank()) ps.add(cb.equal(cb.lower(r.get("category")), category.trim().toLowerCase(Locale.ROOT)));
            if (type != null && !type.isBlank() && !"ANY".equals(type)) {
                try { ps.add(cb.equal(r.get("type"), CatalogItemType.valueOf(type))); } catch (IllegalArgumentException ignored) { }
            }
            return cb.and(ps.toArray(new jakarta.persistence.criteria.Predicate[0]));
        }, PageRequest.of(0, Math.max(1, Math.min(limit, 10)), Sort.by("displayOrder").and(Sort.by("name")))).getContent().stream().map(CatalogService::customerItem).toList();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> publishedItem(UUID orgId, String id) {
        UUID uid;
        try { uid = UUID.fromString(id); } catch (IllegalArgumentException e) { return null; }
        return items.findByIdAndOrgId(uid, orgId).filter(i -> i.getStatus() == CatalogStatus.PUBLISHED).map(CatalogService::customerItem).orElse(null);
    }
}
