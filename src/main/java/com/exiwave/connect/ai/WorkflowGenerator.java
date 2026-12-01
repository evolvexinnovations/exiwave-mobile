package com.exiwave.connect.ai;

import com.exiwave.assistant.AssistantAnswerer;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.ai.Blueprint.Action;
import com.exiwave.connect.ai.Blueprint.Field;
import com.exiwave.connect.ai.Blueprint.Option;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.industry.IndustryCatalogService;
import com.exiwave.connect.industry.IndustryEntry;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowService;
import com.exiwave.connect.workflow.ScheduleRule;
import com.exiwave.connect.workflow.WorkflowValidator;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.util.*;

/**
 * "Describe your workflow" → an editable draft. Exi (the ExiWave assistant's AI provider) turns the owner's words into a
 * small typed {@link Blueprint}; without a provider, or when it doesn't answer, {@link RulesBlueprinter} drafts one. The
 * compiler builds an ordinary definition from existing steps, the normal validator checks it, and the owner gets the draft
 * plus what still needs setting up. Nothing is saved or published here — creating the workflow and publishing it stay
 * explicit actions. The AI never sees credentials, connector settings or customer data: only the description, the
 * business name and its industry.
 */
@Service
public class WorkflowGenerator {
    public record GenerateRequest(@NotBlank @Size(min = 10, max = 2000) String description, UUID businessAccountId, @Size(max = 8) String language) {}
    /** The guided setup: the owner answers questions instead of describing, and the same compiler builds the steps. */
    public record ComposeRequest(@Size(max = 110) String name, @Size(max = 1000) String welcome, @Size(max = 500) String menuTitle,
                                 @jakarta.validation.constraints.NotEmpty @Size(max = 10) List<Blueprint.Option> options, UUID businessAccountId) {}
    /** Ready-made workflows besides the welcome menu: a keyword reply, or a reminder at a fixed time. */
    public enum RecipeKind { KEYWORD_REPLY, TEAM_REMINDER }
    public record RecipeRequest(@jakarta.validation.constraints.NotNull RecipeKind kind, @Size(max = 110) String name, UUID businessAccountId,
                                @Size(max = 20) List<@Size(max = 60) String> keywords, @Size(max = 20) String match, Blueprint.Option action,
                                @Size(max = 5) String time, @Size(max = 7) List<@Size(max = 10) String> days, @Size(max = 20) List<UUID> recipients,
                                @Size(max = 120) String title, @Size(max = 1000) String message, boolean createTask) {}
    public record OptionSummary(String label, String action, int questions, List<String> submenu) {}
    public record GenerateResult(String source, String name, WorkflowDefinition definition, WorkflowValidator.Result validation, List<OptionSummary> menu,
                                 List<String> toSetUp, List<String> sampleConversation, String industry, UUID businessAccountId) {}

    static final String SYSTEM = """
            You design customer-chat workflows for ExiWave Connect (a WhatsApp-style business chat). Turn the business owner's description
            into ONE JSON object and nothing else (no prose, no code fences), with this shape:
            {"name": string, "welcome": string, "menuTitle": string,
             "options": [ {"label": string (max 24 chars), "action": "INFO"|"FORM"|"PRODUCTS"|"LOOKUP"|"HANDOFF"|"SUBMENU",
                           "text": string (INFO: the information; FORM: thank-you message; HANDOFF: message; SUBMENU: menu text),
                           "fields": [ {"variable": camelCase, "question": string, "type": "TEXT"|"NUMBER"|"EMAIL"|"PHONE"|"DATE"} ],
                           "category": string (PRODUCTS only, optional), "system": string (LOOKUP only: which system of theirs holds the data),
                           "submenu": [ options without submenu ] } ],
             "missing": [ string ] }
            Rules:
            - 2 to 10 main options; submenus one level deep, at most 10 options.
            - FORM = ask the fields one by one, then the team follows up. LOOKUP = data must come from the business's own system
              (status, balance, reports, availability). PRODUCTS = items from their catalog. HANDOFF = a person takes over.
            - Never ask for OTPs, PINs, passwords, CVV or card numbers. Never invent URLs, API endpoints, phone numbers, prices or credentials.
            - Anything the owner must still provide (system connections, real texts, catalog items, phone numbers) goes in "missing".
            - Write customer-facing texts in the language of the description, short and friendly. You may use {{business.name}} and {{customer.name}}.""";

    private final AssistantAnswerer exi;
    private final WorkflowService workflows;
    private final ConnectRepositories.BusinessAccounts businesses;
    private final IndustryCatalogService industries;
    private final ConnectAccess access;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final MeterRegistry metrics;
    private final ObjectMapper json;
    private final ConnectRepositories.Members members;
    private final com.exiwave.connect.catalog.CatalogService catalog;

    public WorkflowGenerator(AssistantAnswerer exi, WorkflowService workflows, ConnectRepositories.BusinessAccounts businesses, IndustryCatalogService industries,
                             ConnectAccess access, RateLimiter rateLimiter, AuditService audit, MeterRegistry metrics, ObjectMapper json,
                             ConnectRepositories.Members members, com.exiwave.connect.catalog.CatalogService catalog) {
        this.catalog = catalog;
        this.members = members;
        this.exi = exi; this.workflows = workflows; this.businesses = businesses; this.industries = industries; this.access = access;
        this.rateLimiter = rateLimiter; this.audit = audit; this.metrics = metrics; this.json = json;
    }

    public boolean aiAvailable() { return exi.enabled(); }

    @Transactional(readOnly = true)
    public GenerateResult generate(AuthenticatedUser me, UUID orgId, GenerateRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        rateLimiter.check("connect:generate:" + me.userId(), 20, Duration.ofHours(1));
        BusinessAccount biz = pickBusiness(ctx, req.businessAccountId());
        String industry = industryLabel(ctx.org());
        String businessName = biz != null ? biz.getDisplayName() : ctx.org().getName();
        String description = req.description().trim();

        Drafted dr = blueprint(businessName, industry, description);
        Blueprint bp = dr.bp();
        String source = dr.source();
        if ("RULES".equals(source) && exi.enabled())
            return finish(me, ctx, biz, bp, source, industry, "Exi's AI didn't answer, so this draft was made from your description with built-in rules. Check the options.");
        return finish(me, ctx, biz, bp, source, industry, null);
    }

    private record Drafted(Blueprint bp, String source) {}

    /** The owner's words → menu options: Exi's AI when it is configured and answers, otherwise the built-in rules. */
    private Drafted blueprint(String businessName, String industry, String description) {
        if (exi.enabled()) {
            try {
                String user = "Business: " + businessName + "\nIndustry: " + (industry == null ? "not given" : industry) + "\nDescription:\n" + description;
                Optional<String> r = exi.draft(List.of(Map.of("role", "system", "content", SYSTEM), Map.of("role", "user", "content", user)), 2500);
                Blueprint bp = r.isPresent() ? parse(r.get()) : null;
                if (bp != null) return new Drafted(bp, "EXI_AI");
            } catch (RuntimeException e) {
                org.slf4j.LoggerFactory.getLogger(getClass()).warn("workflow generation via Exi failed: {}", e.getClass().getSimpleName());
            }
        }
        return new Drafted(RulesBlueprinter.draft(description, businessName, industry), "RULES");
    }

    /** What Exi understood, for the guided setup to show as buttons the owner can check (nothing is built or saved). */
    public record PlanResult(String welcome, String menuTitle, List<Blueprint.Option> options, List<String> missing, String source, String industry) {}

    @Transactional(readOnly = true)
    public PlanResult plan(AuthenticatedUser me, UUID orgId, GenerateRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        rateLimiter.check("connect:generate:" + me.userId(), 40, Duration.ofHours(1));
        BusinessAccount biz = pickBusiness(ctx, req.businessAccountId());
        String industry = industryLabel(ctx.org());
        Drafted dr = blueprint(biz != null ? biz.getDisplayName() : ctx.org().getName(), industry, req.description().trim());
        Blueprint bp = dr.bp();
        List<Blueprint.Option> opts = bp.options() == null ? List.of() : bp.options().stream().filter(o -> o != null && o.label() != null && !o.label().isBlank()).limit(10)
                .map(o -> o.action() == Blueprint.Action.SUBMENU ? new Blueprint.Option(o.label(), o.description(), Blueprint.Action.INFO,
                        o.text() != null ? o.text() : o.submenu() == null ? null : String.join("\n", o.submenu().stream().map(x -> "• " + x.label()).toList()), List.of(), null, null, List.of()) : o)
                .toList();
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "WORKFLOW_PLANNED", "org", ctx.orgId().toString(), "SUCCESS", dr.source());
        return new PlanResult(bp.welcome(), bp.menuTitle(), opts, bp.missing() == null ? List.of() : bp.missing(), dr.source(), industry);
    }

    /**
     * Guided setup: the owner picked the welcome, the menu options and what each one does; this builds the same kind of
     * draft as {@link #generate}. Nothing is saved — the console shows the preview, then creates or replaces the draft.
     */
    @Transactional(readOnly = true)
    public GenerateResult compose(AuthenticatedUser me, UUID orgId, ComposeRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        rateLimiter.check("connect:compose:" + me.userId(), 120, Duration.ofHours(1));
        BusinessAccount biz = pickBusiness(ctx, req.businessAccountId());
        Blueprint bp = new Blueprint(req.name(), req.welcome(), req.menuTitle(), req.options(), List.of());
        return finish(me, ctx, biz, bp, "GUIDED", industryLabel(ctx.org()), null);
    }

    private static final java.util.regex.Pattern CATALOG_NOTE = java.util.regex.Pattern.compile("^Add published items(?: in the category \"(.*)\")? to your Product Catalog for .*");

    /** "Add published items…" is only shown while the catalog really has nothing published there. */
    private List<String> withoutSatisfied(UUID orgId, List<String> notes) {
        List<String> out = new ArrayList<>();
        for (String n : notes) {
            var m = CATALOG_NOTE.matcher(n);
            if (m.matches() && !catalog.published(orgId, m.group(1), "ANY", 1).isEmpty()) continue;
            out.add(n);
        }
        return out;
    }

    /** Guided setup for the other kinds of workflow. Nothing is saved — same as {@link #compose}. */
    @Transactional(readOnly = true)
    public GenerateResult recipe(AuthenticatedUser me, UUID orgId, RecipeRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        rateLimiter.check("connect:compose:" + me.userId(), 120, Duration.ofHours(1));
        BlueprintCompiler.Compiled compiled;
        BusinessAccount biz = null;
        List<OptionSummary> menu = List.of();
        String defaultName;
        if (req.kind() == RecipeKind.KEYWORD_REPLY) {
            biz = pickBusiness(ctx, req.businessAccountId());
            compiled = BlueprintCompiler.compileKeyword(req.keywords(), req.match(), req.action(), biz == null ? null : biz.getId());
            if (req.action() != null && req.action().label() != null) menu = summary(new Blueprint(null, null, null, List.of(req.action()), List.of()));
            defaultName = "Reply to \"" + (req.keywords() == null || req.keywords().isEmpty() ? "keyword" : req.keywords().get(0)) + "\"";
        } else {
            List<UUID> people = req.recipients() == null ? List.of() : req.recipients();
            for (UUID u : people) {
                var m = members.findByOrgIdAndUserId(ctx.orgId(), u);
                if (m.isEmpty() || m.get().getStatus() != com.exiwave.connect.domain.ConnectEnums.MemberStatus.ACTIVE)
                    throw ApiException.badRequest("Reminders can only go to people in your team.");
            }
            try { ScheduleRule.fromConfig(Map.of("time", Objects.toString(req.time(), ""), "days", req.days() == null ? List.of() : req.days())); }
            catch (IllegalArgumentException e) { throw ApiException.badRequest(e.getMessage()); }
            compiled = BlueprintCompiler.compileReminder(req.time(), req.days(), people, req.title(), req.message(), req.createTask());
            defaultName = req.title() == null || req.title().isBlank() ? "Daily reminder" : req.title().trim();
        }
        List<String> setUp = new ArrayList<>(withoutSatisfied(ctx.orgId(), compiled.notes()));
        if (req.kind() == RecipeKind.KEYWORD_REPLY && biz == null)
            setUp.add(0, "Create a business account (Business page) and pick it on the first step — that is where customers message you.");
        WorkflowValidator.Result v = workflows.validate(ctx.orgId(), compiled.definition());
        metrics.counter("exiwave.connect.generate", "source", "RECIPE_" + req.kind()).increment();
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "WORKFLOW_DRAFT_GENERATED", "organization", ctx.orgId().toString(), "SUCCESS",
                "RECIPE_" + req.kind() + " " + compiled.definition().nodes().size() + " steps");
        String name = req.name() == null || req.name().isBlank() ? defaultName : req.name().trim();
        return new GenerateResult("GUIDED", name.length() > 110 ? name.substring(0, 110) : name, compiled.definition(), v, menu, setUp,
                compiled.sampleConversation(), industryLabel(ctx.org()), biz == null ? null : biz.getId());
    }

    private GenerateResult finish(AuthenticatedUser me, OrgContext ctx, BusinessAccount biz, Blueprint bp, String source, String industry, String firstNote) {
        BlueprintCompiler.Compiled compiled = BlueprintCompiler.compile(bp, biz == null ? null : biz.getId());
        List<String> setUp = new ArrayList<>(withoutSatisfied(ctx.orgId(), compiled.notes()));
        if (biz == null) setUp.add(0, "Create a business account (Business page) and pick it on the \"Customer says Hi\" step — that is where customers message you.");
        if (firstNote != null) setUp.add(0, firstNote);
        WorkflowValidator.Result v = workflows.validate(ctx.orgId(), compiled.definition());
        metrics.counter("exiwave.connect.generate", "source", source).increment();
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "WORKFLOW_DRAFT_GENERATED", "organization", ctx.orgId().toString(), "SUCCESS",
                source + " " + compiled.definition().nodes().size() + " steps");
        String name = bp.name() == null || bp.name().isBlank() ? "Welcome workflow" : bp.name().trim();
        return new GenerateResult(source, name.length() > 110 ? name.substring(0, 110) : name, compiled.definition(), v, summary(bp), setUp,
                compiled.sampleConversation(), industry, biz == null ? null : biz.getId());
    }

    private BusinessAccount pickBusiness(OrgContext ctx, UUID requested) {
        if (requested != null) return businesses.findByIdAndOrgId(requested, ctx.orgId()).orElseThrow(() -> ApiException.badRequest("Unknown business account."));
        List<BusinessAccount> all = businesses.findByOrgIdOrderByDisplayNameAsc(ctx.orgId());
        return all.size() == 1 ? all.get(0) : null;
    }

    private String industryLabel(com.exiwave.connect.domain.Organization o) {
        String sector = industries.find(o.getIndustryCode()).map(IndustryEntry::getName).orElse(null);
        String sub = industries.find(o.getSubIndustryCode()).map(IndustryEntry::getName).orElse(null);
        if (sector == null) return o.getIndustry() == null ? null : o.getIndustry().name().toLowerCase(Locale.ROOT).replace('_', ' ');
        return sub == null ? sector : sector + " — " + sub;
    }

    private static List<OptionSummary> summary(Blueprint bp) {
        List<OptionSummary> out = new ArrayList<>();
        if (bp.options() == null) return out;
        for (Option o : bp.options()) {
            if (o == null || o.label() == null) continue;
            out.add(new OptionSummary(o.label(), o.action() == null ? "INFO" : o.action().name(), o.fields() == null ? 0 : o.fields().size(),
                    o.submenu() == null ? List.of() : o.submenu().stream().filter(s -> s != null && s.label() != null).map(Option::label).toList()));
            if (out.size() >= 10) break;
        }
        return out;
    }

    /** Lenient parse of the model's JSON (code fences and surrounding prose tolerated). Null when it isn't a usable blueprint. */
    Blueprint parse(String content) {
        if (content == null) return null;
        int a = content.indexOf('{'), b = content.lastIndexOf('}');
        if (a < 0 || b <= a) return null;
        try {
            JsonNode n = json.readTree(content.substring(a, b + 1));
            List<Option> options = options(n.path("options"), true);
            if (options.isEmpty()) return null;
            List<String> missing = new ArrayList<>();
            for (JsonNode m : n.path("missing")) if (m.isTextual()) missing.add(m.asText());
            return new Blueprint(text(n, "name"), text(n, "welcome"), text(n, "menuTitle"), options, missing);
        } catch (Exception e) {
            return null;
        }
    }

    private static List<Option> options(JsonNode arr, boolean allowSub) {
        List<Option> out = new ArrayList<>();
        if (!arr.isArray()) return out;
        for (JsonNode o : arr) {
            String label = text(o, "label");
            if (label == null) continue;
            Action action;
            try { action = Action.valueOf(Objects.requireNonNullElse(text(o, "action"), "INFO").trim().toUpperCase(Locale.ROOT)); }
            catch (IllegalArgumentException e) { action = Action.INFO; }
            List<Field> fields = new ArrayList<>();
            for (JsonNode f : o.path("fields")) {
                String q = text(f, "question");
                if (q != null) fields.add(new Field(text(f, "variable"), q, text(f, "type")));
            }
            out.add(new Option(label, text(o, "description"), action, text(o, "text"), fields, text(o, "category"), text(o, "system"),
                    allowSub ? options(o.path("submenu"), false) : List.of()));
        }
        return out;
    }

    private static String text(JsonNode n, String k) {
        JsonNode v = n.path(k);
        return v.isTextual() && !v.asText().isBlank() ? v.asText().trim() : null;
    }
}
