package com.exiwave.identity;

/**
 * Super Admin "sign-up and sign-in by country" rule (EXI-SIP). Implemented in the security module; identity only
 * asks. {@code region} is the phone number's ISO 3166 two-letter region.
 */
public interface SignInCountryPolicy {
    /** May a NEW account be created for a number from this region? */
    boolean allowsNewAccount(String region);

    /** May an EXISTING account from this region sign in? (Only refused when the rule applies to existing accounts.) */
    boolean allowsExistingAccount(String region);
}
