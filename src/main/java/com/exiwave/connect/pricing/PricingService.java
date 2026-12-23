package com.exiwave.connect.pricing;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.trust.TrustProperties;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * Pricing v2. The category tick is a subscription ({@code TICK_MONTHLY} / {@code TICK_YEARLY}); every live workflow pays its
 * own month by <b>size band</b>. A workflow's size is its number of steps (triggers aside); steps that reach the business's
 * own systems or send email/SMS ({@link #HEAVY}) count {@value #HEAVY_UNITS}. The first band whose maximum it fits is its band.
 * Prices live in {@code connect_price} so ExiWave admins can change them without a release; amounts are always taken from
 * here on the server, never from the browser.
 */
@Service
public class PricingService {
    public static final Set<String> HEAVY = Set.of("CALL_API", "ORDER_LOOKUP", "ORDER_UPDATE", "SEND_EMAIL", "SEND_SMS", "PAYMENT_LINK", "PAYMENT_STATUS");
    public static final int HEAVY_UNITS = 3;
    public static final String TICK_MONTHLY = "TICK_MONTHLY", TICK_YEARLY = "TICK_YEARLY";
    /** Large band includes up to this row's max_units; every further 10 units (or part) adds its amount. */
    public static final String EXTRA = "XL_PER_10";
    public static final int EXTRA_BLOCK = 10;

    /**
     * A price band. {@code extra} is the number of 10-unit blocks above what the largest band includes (0 for every normal
     * band); such a band's code is the base code plus "+n" (e.g. "WF_LARGE+3") so a paid month remembers how big it was.
     */
    public record Band(String code, String label, Integer maxUnits, long amountPaise, int rank, int extra) {
        public Band(String code, String label, Integer maxUnits, long amountPaise, int rank) { this(code, label, maxUnits, amountPaise, rank, 0); }
        public String price() { return rupees(amountPaise) + "/month"; }
        /** Bigger is more: band order first, then the extra blocks. */
        public long level() { return rank * 1_000_000L + extra; }
    }
    /** The extra-size rule: the largest band includes {@code includedUnits}; each further block of 10 costs {@code perBlockPaise}. */
    public record Extra(int includedUnits, long perBlockPaise) {}
    public record Size(int steps, int heavySteps, int units, Band band) {}
    public record PriceView(String code, String label, Integer maxUnits, long amountPaise, String display, boolean band, Instant updatedAt) {}
    public record Pricing(PriceView tickMonthly, PriceView tickYearly, List<PriceView> bands, int heavyUnits, List<String> heavySteps, int graceDays, String currency,
                          PriceView extra) {}
    public record UpdatePrice(@jakarta.validation.constraints.Size(min = 2, max = 60) String label, @Min(1) @Max(10_000) Integer maxUnits,
                              @NotNull @Min(0) @Max(100_000_000) Long amountPaise) {}

    private final PriceRepository prices;
    private final ConnectAccess access;
    private final AuditService audit;
    private final TrustProperties props;
    private final Clock clock;

    public PricingService(PriceRepository prices, ConnectAccess access, AuditService audit, TrustProperties props, Clock clock) {
        this.prices = prices; this.access = access; this.audit = audit; this.props = props; this.clock = clock;
    }

    /** Tick prices start from exiwave.connect.trust.monthly-paise / yearly-paise; after that, Admin → Pricing owns them. */
    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void ensureTickPrices() {
        if (!prices.existsById(TICK_MONTHLY)) prices.save(new PriceEntry(TICK_MONTHLY, "Verification — monthly", null, props.monthlyPaise(), 1, clock.instant()));
        if (!prices.existsById(TICK_YEARLY)) prices.save(new PriceEntry(TICK_YEARLY, "Verification — yearly", null, props.yearlyPaise(), 2, clock.instant()));
    }

    public long tickMonthly() { return prices.findById(TICK_MONTHLY).map(PriceEntry::getAmountPaise).orElse(props.monthlyPaise()); }
    public long tickYearly() { return prices.findById(TICK_YEARLY).map(PriceEntry::getAmountPaise).orElse(props.yearlyPaise()); }

    public List<Band> bands() {
        List<Band> out = new ArrayList<>();
        int rank = 0;
        for (PriceEntry p : prices.findAllByOrderBySortOrderAsc()) if (p.isBand()) out.add(new Band(p.getCode(), p.getLabel(), p.getMaxUnits(), p.getAmountPaise(), rank++));
        if (out.isEmpty()) throw ApiException.invalidState("Workflow prices are not set up. Ask ExiWave support.");
        return out;
    }

    public Optional<Extra> extra() {
        return prices.findById(EXTRA).filter(p -> p.getMaxUnits() != null).map(p -> new Extra(p.getMaxUnits(), p.getAmountPaise()));
    }

    /** A band by its code, including the extra-size form "WF_LARGE+3" (priced at today's prices). */
    public Optional<Band> band(String code) {
        if (code == null) return Optional.empty();
        List<Band> bands = bands();
        int plus = code.indexOf('+');
        if (plus < 0) return bands.stream().filter(b -> b.code().equals(code)).findFirst();
        String base = code.substring(0, plus);
        int blocks;
        try { blocks = Integer.parseInt(code.substring(plus + 1)); } catch (NumberFormatException e) { return Optional.empty(); }
        Band last = bands.get(bands.size() - 1);
        if (!last.code().equals(base) || blocks < 1) return Optional.empty();
        return Optional.of(extend(last, blocks, extra().orElse(null)));
    }

    public Size size(WorkflowDefinition def) { return size(def, bands(), extra().orElse(null)); }

    static Size size(WorkflowDefinition def, List<Band> bands) { return size(def, bands, null); }

    static Band extend(Band last, int blocks, Extra x) {
        long per = x == null ? 0 : x.perBlockPaise();
        String label = last.label() + " + " + (blocks * EXTRA_BLOCK) + " more units";
        return new Band(last.code() + "+" + blocks, label, null, last.amountPaise() + blocks * per, last.rank(), blocks);
    }

    static Size size(WorkflowDefinition def, List<Band> bands, Extra extra) {
        int steps = 0, heavy = 0;
        if (def != null && def.nodes() != null) for (WorkflowDefinition.Node n : def.nodes()) {
            boolean trigger = NodeType.parse(n.type()).map(t -> t.kind() == NodeType.Kind.TRIGGER).orElse(n.type() != null && n.type().startsWith("TRIGGER_"));
            if (trigger) continue;
            steps++;
            if (n.type() != null && HEAVY.contains(n.type())) heavy++;   // Set.of rejects null lookups
        }
        int units = steps + heavy * (HEAVY_UNITS - 1);
        Band pick = bands.get(bands.size() - 1);
        for (Band b : bands) if (b.maxUnits() == null || units <= b.maxUnits()) { pick = b; break; }
        // Above what the largest band includes, every further 10 units (or part of 10) adds the extra price.
        if (extra != null && pick == bands.get(bands.size() - 1) && pick.maxUnits() == null && units > extra.includedUnits()) {
            int blocks = (units - extra.includedUnits() + EXTRA_BLOCK - 1) / EXTRA_BLOCK;
            pick = extend(pick, blocks, extra);
        }
        return new Size(steps, heavy, units, pick);
    }

    public Pricing pricing() {
        List<PriceEntry> all = prices.findAllByOrderBySortOrderAsc();
        PriceView m = all.stream().filter(p -> p.getCode().equals(TICK_MONTHLY)).findFirst().map(PricingService::view)
                .orElse(new PriceView(TICK_MONTHLY, "Verification — monthly", null, props.monthlyPaise(), rupees(props.monthlyPaise()) + "/month", false, null));
        PriceView y = all.stream().filter(p -> p.getCode().equals(TICK_YEARLY)).findFirst().map(PricingService::view)
                .orElse(new PriceView(TICK_YEARLY, "Verification — yearly", null, props.yearlyPaise(), rupees(props.yearlyPaise()) + "/year", false, null));
        return new Pricing(m, y, all.stream().filter(PriceEntry::isBand).map(PricingService::view).toList(), HEAVY_UNITS,
                HEAVY.stream().sorted().toList(), props.graceDays(), props.currency(),
                all.stream().filter(p -> p.getCode().equals(EXTRA)).findFirst().map(PricingService::view).orElse(null));
    }

    /** The price editor (super administrators); everyone else reads {@link #pricing()} through /connect/pricing. */
    @Transactional(readOnly = true)
    public Pricing adminPricing(AuthenticatedUser me) {
        access.requireSuperAdmin(me);
        return pricing();
    }

    /** Super administrators only. Band maximums must keep increasing and the last band stays open-ended. Audited. */
    @Transactional
    public Pricing update(AuthenticatedUser me, String code, UpdatePrice req) {
        access.requireSuperAdmin(me);
        PriceEntry p = prices.findById(code).orElseThrow(() -> ApiException.notFound("Price"));
        String label = req.label() == null || req.label().isBlank() ? p.getLabel() : req.label().trim();
        Integer max = p.isBand() || EXTRA.equals(code) ? req.maxUnits() : null;
        if (EXTRA.equals(code)) {
            if (max == null) throw ApiException.badRequest("Say up to how many units the largest band includes.");
            Integer biggest = prices.findAllByOrderBySortOrderAsc().stream().filter(PriceEntry::isBand).map(PriceEntry::getMaxUnits)
                    .filter(java.util.Objects::nonNull).max(Integer::compare).orElse(0);
            if (max <= biggest) throw ApiException.badRequest("The largest band must include more than " + biggest + " units (the band before it).");
        }
        if (p.isBand()) {
            List<PriceEntry> bands = prices.findAllByOrderBySortOrderAsc().stream().filter(PriceEntry::isBand).toList();
            boolean last = bands.get(bands.size() - 1).getCode().equals(code);
            if (last && max != null) throw ApiException.badRequest("The largest band has no maximum: every bigger workflow falls into it.");
            if (!last && max == null) throw ApiException.badRequest("Give this band a maximum number of units.");
            Integer prev = null;
            for (PriceEntry b : bands) {
                Integer m = b.getCode().equals(code) ? max : b.getMaxUnits();
                if (m != null && prev != null && m <= prev) throw ApiException.badRequest("Each band's maximum must be larger than the band before it.");
                if (m != null) prev = m;
            }
        }
        String before = p.getAmountPaise() + (p.getMaxUnits() == null ? "" : "/" + p.getMaxUnits());
        p.update(label, max, req.amountPaise(), me.userId(), clock.instant());
        prices.save(p);
        audit.record(me.userId(), me.deviceId(), "PRICE_UPDATED", "price", code, "SUCCESS", before + " -> " + req.amountPaise() + (max == null ? "" : "/" + max));
        return pricing();
    }

    static PriceView view(PriceEntry p) {
        String unit = TICK_YEARLY.equals(p.getCode()) ? "/year" : "/month";
        return new PriceView(p.getCode(), p.getLabel(), p.getMaxUnits(), p.getAmountPaise(), rupees(p.getAmountPaise()) + unit, p.isBand(), p.getUpdatedAt());
    }

    /** "₹1,00,00,000" — Indian grouping (lakh / crore); paise only when there are any ("₹499", "₹499.50"). */
    public static String rupees(long paise) {
        boolean neg = paise < 0;
        long abs = Math.abs(paise), whole = abs / 100, frac = abs % 100;
        String digits = Long.toString(whole);
        StringBuilder out = new StringBuilder();
        if (digits.length() <= 3) out.append(digits);
        else {
            String head = digits.substring(0, digits.length() - 3), tail = digits.substring(digits.length() - 3);
            for (int i = 0; i < head.length(); i++) {
                if (i > 0 && (head.length() - i) % 2 == 0) out.append(',');
                out.append(head.charAt(i));
            }
            out.append(',').append(tail);
        }
        return (neg ? "-₹" : "₹") + out + (frac == 0 ? "" : String.format(".%02d", frac));
    }

}
