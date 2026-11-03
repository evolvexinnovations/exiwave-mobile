package com.exiwave.connect.industry;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.domain.ConnectEnums.Industry;
import com.exiwave.connect.support.Json;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.*;

/**
 * Industry catalogue: sectors and sub-industries as master data. Platform admins add, rename, reorder or retire entries
 * in the console — no code change. Each entry carries a verification <i>family</i> (one of {@link Industry}) that decides
 * document and email rules and the tick colour; the workflow engine never branches on industry codes.
 */
@Service
public class IndustryCatalogService {
    public record IndustryView(String code, String name, String description, String family, Map<String, Object> labels, int sortOrder, boolean active,
                               List<IndustryView> subIndustries) {}
    public record SaveIndustry(@NotBlank @Pattern(regexp = "^[A-Z][A-Z0-9_]{1,47}$", message = "Use capital letters, digits and _ (e.g. PET_CARE).") String code,
                               @Size(max = 48) String parentCode, @NotBlank @Size(max = 80) String name, @Size(max = 300) String description,
                               @Size(max = 24) String family, Map<@Size(max = 8) String, @Size(max = 80) String> labels, Integer sortOrder) {}
    public record UpdateIndustry(@Size(min = 1, max = 80) String name, @Size(max = 300) String description, @Size(max = 24) String family,
                                 Map<@Size(max = 8) String, @Size(max = 80) String> labels, Integer sortOrder, Boolean active) {}
    /** A resolved choice: the sector, the optional sub-industry, and the verification family they map to. */
    public record Resolved(IndustryEntry sector, IndustryEntry sub, Industry family) {}

    private final IndustryRepository repo;
    private final ConnectAccess access;
    private final AuditService audit;
    private final Clock clock;

    public IndustryCatalogService(IndustryRepository repo, ConnectAccess access, AuditService audit, Clock clock) {
        this.repo = repo; this.access = access; this.audit = audit; this.clock = clock;
    }

    /** Active sectors with their active sub-industries (what business owners choose from). Admins can include retired ones. */
    @Transactional(readOnly = true)
    public List<IndustryView> tree(boolean includeInactive) {
        List<IndustryEntry> all = repo.findAllByOrderBySortOrderAscNameAsc();
        Map<String, List<IndustryView>> subs = new HashMap<>();
        for (IndustryEntry e : all)
            if (!e.isSector() && (includeInactive || e.isActive())) subs.computeIfAbsent(e.getParentCode(), k -> new ArrayList<>()).add(view(e, List.of()));
        List<IndustryView> out = new ArrayList<>();
        for (IndustryEntry e : all)
            if (e.isSector() && (includeInactive || e.isActive())) out.add(view(e, subs.getOrDefault(e.getCode(), List.of())));
        return out;
    }

    @Transactional(readOnly = true)
    public List<IndustryView> adminTree(AuthenticatedUser me) {
        access.requirePlatform(me);
        return tree(true);
    }

    /** Validates a sector (+ optional sub-industry of that sector), both active. */
    @Transactional(readOnly = true)
    public Resolved resolve(String sectorCode, String subCode) {
        if (sectorCode == null || sectorCode.isBlank()) throw ApiException.badRequest("Choose your industry.");
        IndustryEntry sector = repo.findById(sectorCode.trim()).filter(IndustryEntry::isActive).filter(IndustryEntry::isSector)
                .orElseThrow(() -> ApiException.badRequest("Unknown industry."));
        IndustryEntry sub = null;
        if (subCode != null && !subCode.isBlank()) {
            sub = repo.findById(subCode.trim()).filter(IndustryEntry::isActive).filter(e -> sector.getCode().equals(e.getParentCode()))
                    .orElseThrow(() -> ApiException.badRequest("That sub-industry doesn't belong to " + sector.getName() + "."));
        }
        return new Resolved(sector, sub, Industry.valueOf((sub != null ? sub : sector).getFamily()));
    }

    @Transactional
    public IndustryView create(AuthenticatedUser me, SaveIndustry req) {
        access.requirePlatform(me);
        if (repo.existsById(req.code())) throw ApiException.conflict("The code " + req.code() + " already exists.");
        IndustryEntry parent = null;
        if (req.parentCode() != null && !req.parentCode().isBlank()) {
            parent = repo.findById(req.parentCode()).filter(IndustryEntry::isSector).orElseThrow(() -> ApiException.badRequest("The parent must be a sector."));
        }
        String family = family(req.family() != null ? req.family() : parent != null ? parent.getFamily() : "OTHER");
        int order = req.sortOrder() != null ? req.sortOrder() : (int) (parent == null ? repo.count() : repo.countByParentCode(parent.getCode()) + 1) * 10;
        IndustryEntry e = repo.save(new IndustryEntry(req.code(), parent == null ? null : parent.getCode(), req.name().trim(),
                req.description() == null ? "" : req.description().trim(), family, labels(req.labels()), order, clock.instant()));
        audit.record(me.userId(), me.deviceId(), "INDUSTRY_CREATED", "industry", e.getCode(), "SUCCESS", e.getName());
        return view(e, List.of());
    }

    @Transactional
    public IndustryView update(AuthenticatedUser me, String code, UpdateIndustry req) {
        access.requirePlatform(me);
        IndustryEntry e = repo.findById(code).orElseThrow(() -> ApiException.notFound("Industry"));
        if (Boolean.FALSE.equals(req.active()) && "OTHER".equals(code)) throw ApiException.badRequest("\"Other Businesses\" can't be retired.");
        e.update(req.name() == null ? null : req.name().trim(), req.description(), req.family() == null ? null : family(req.family()),
                req.labels() == null ? null : labels(req.labels()), req.sortOrder(), req.active(), clock.instant());
        repo.save(e);
        audit.record(me.userId(), me.deviceId(), "INDUSTRY_UPDATED", "industry", code, "SUCCESS", req.active() == null ? null : "active:" + req.active());
        return view(e, List.of());
    }

    public Optional<IndustryEntry> find(String code) { return code == null ? Optional.empty() : repo.findById(code); }

    private static String family(String raw) {
        try { return Industry.valueOf(raw.trim().toUpperCase(Locale.ROOT)).name(); }
        catch (IllegalArgumentException ex) { throw ApiException.badRequest("Unknown verification family " + raw + "."); }
    }

    private static String labels(Map<String, String> in) {
        if (in == null) return "{}";
        Map<String, String> clean = new TreeMap<>();
        in.forEach((k, v) -> { if (k != null && k.matches("[a-z]{2,3}(-[A-Z]{2})?") && v != null && !v.isBlank()) clean.put(k, v.trim()); });
        return Json.write(clean);
    }

    static IndustryView view(IndustryEntry e, List<IndustryView> subs) {
        return new IndustryView(e.getCode(), e.getName(), e.getDescription(), e.getFamily(), Json.map(e.getLabels()), e.getSortOrder(), e.isActive(), subs);
    }
}
