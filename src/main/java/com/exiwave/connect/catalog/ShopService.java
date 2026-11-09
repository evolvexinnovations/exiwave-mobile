package com.exiwave.connect.catalog;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.business.BusinessAccountService;
import com.exiwave.connect.domain.CatalogItem;
import com.exiwave.connect.domain.ConnectEnums.CatalogItemType;
import com.exiwave.connect.domain.ConnectEnums.CatalogStatus;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.web.ConnectDtos.BusinessDirectoryEntry;
import com.exiwave.connect.web.ConnectDtos.ShopCategory;
import com.exiwave.connect.web.ConnectDtos.ShopView;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

/**
 * The shop customers see in the app (business profile → Shop): every published product and service with its photo,
 * price and details, by category, searchable. Only what the business published; nothing internal (external ids, which
 * workflow an item starts) leaves the server. Same visibility as the business directory.
 */
@Service
public class ShopService {
    /** Things people buy or book; menu-only entries (info, links, support, "start a workflow") stay in the chat menu. */
    public static final Set<CatalogItemType> GOODS = EnumSet.of(CatalogItemType.PRODUCT, CatalogItemType.SERVICE, CatalogItemType.APPOINTMENT);
    public static final int MAX_PAGE = 50;

    private final BusinessAccountService businesses;
    private final ConnectRepositories.BusinessAccounts accounts;
    private final ConnectRepositories.CatalogItems items;

    public ShopService(BusinessAccountService businesses, ConnectRepositories.BusinessAccounts accounts, ConnectRepositories.CatalogItems items) {
        this.businesses = businesses;
        this.accounts = accounts;
        this.items = items;
    }

    @Transactional(readOnly = true)
    public ShopView shop(AuthenticatedUser me, String handle, String category, String q, int page, int size) {
        BusinessDirectoryEntry entry = businesses.byHandle(me, handle);   // rate limit + "is it listed?" as in search
        UUID orgId = accounts.findById(entry.id()).orElseThrow(() -> ApiException.notFound("Business")).getOrgId();
        List<ShopCategory> cats = new ArrayList<>();
        for (Object[] row : items.shopCategories(orgId, CatalogStatus.PUBLISHED, GOODS))
            cats.add(new ShopCategory(String.valueOf(row[0]), ((Number) row[1]).longValue()));
        String cat = category == null ? null : category.trim();
        String term = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
        if (term.length() > 60) term = term.substring(0, 60);
        String like = "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        boolean search = !term.isEmpty();
        var result = items.findAll((r, cq, cb) -> {
            List<Predicate> ps = new ArrayList<>();
            ps.add(cb.equal(r.get("orgId"), orgId));
            ps.add(cb.equal(r.get("status"), CatalogStatus.PUBLISHED));
            ps.add(r.get("type").in(GOODS));
            if (cat != null && !cat.isEmpty()) ps.add(cb.equal(cb.lower(r.get("category")), cat.toLowerCase(Locale.ROOT)));
            if (search) ps.add(cb.or(cb.like(cb.lower(r.get("name")), like, '\\'), cb.like(cb.lower(r.get("description")), like, '\\'),
                    cb.like(cb.lower(r.get("category")), like, '\\')));
            return cb.and(ps.toArray(new Predicate[0]));
        }, PageRequest.of(Math.max(0, page), Math.max(1, Math.min(size, MAX_PAGE)), Sort.by("displayOrder").and(Sort.by("name")).and(Sort.by("id"))));
        return new ShopView(entry, cats, PageResponse.from(result, ShopService::shopItem));
    }

    /** What a customer may see of an item. */
    public static Map<String, Object> shopItem(CatalogItem i) {
        Map<String, Object> m = CatalogService.customerItem(i);
        m.remove("externalId");
        m.remove("workflowId");
        m.remove("action");
        m.remove("priceMinor");
        return m;
    }
}
