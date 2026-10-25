package com.exiwave.games;

/** Rating bands shown next to a rating: Bronze &lt;1100, Silver &lt;1250, Gold &lt;1400, Platinum &lt;1600, Diamond &lt;1800, Master otherwise. */
public enum Tier {
    BRONZE(1100), SILVER(1250), GOLD(1400), PLATINUM(1600), DIAMOND(1800), MASTER(Integer.MAX_VALUE);

    private final int below;
    Tier(int below) { this.below = below; }

    public static Tier of(int rating) {
        for (Tier t : values()) if (rating < t.below) return t;
        return MASTER;
    }

    /** Capitalised label as the clients display it ("Bronze", "Master"). */
    public String label() { return name().charAt(0) + name().substring(1).toLowerCase(); }
}
