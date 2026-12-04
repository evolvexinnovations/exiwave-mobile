package com.exiwave.sip;

import com.exiwave.identity.SignInCountryPolicy;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Locale;

/** The "sign-up and sign-in by country" policy, as identity asks for it. ALL / ALLOW listed / BLOCK listed. */
@Component
public class CountryGate implements SignInCountryPolicy {
    private final SipPolicies policies;

    public CountryGate(SipPolicies policies) { this.policies = policies; }

    @Override
    public boolean allowsNewAccount(String region) {
        SipPolicies.Policy p = policies.get(Sip.Product.EXIWAVE, "signup_countries");
        return allowed(p.enabled(), p.text("mode"), p.list("countries"), region);
    }

    @Override
    public boolean allowsExistingAccount(String region) {
        SipPolicies.Policy p = policies.get(Sip.Product.EXIWAVE, "signup_countries");
        return !p.flag("applyToExisting") || allowed(p.enabled(), p.text("mode"), p.list("countries"), region);
    }

    /** Pure rule, tested on its own. An unknown region is refused only by an ALLOW list. */
    static boolean allowed(boolean enabled, String mode, List<String> countries, String region) {
        if (!enabled) return true;
        String m = mode == null ? "ALL" : mode.toUpperCase(Locale.ROOT);
        String r = region == null ? "" : region.toUpperCase(Locale.ROOT);
        boolean listed = countries.stream().anyMatch(c -> c.equalsIgnoreCase(r));
        return switch (m) {
            case "ALLOW" -> listed;
            case "BLOCK" -> !listed;
            default -> true;
        };
    }
}
