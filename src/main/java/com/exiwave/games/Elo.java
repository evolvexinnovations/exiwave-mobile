package com.exiwave.games;

/** Standard ELO with a fixed K factor. */
public final class Elo {
    public static final int K = 32;
    private Elo() {}

    public static double expected(int rating, int opponentRating) {
        return 1.0 / (1.0 + Math.pow(10.0, (opponentRating - rating) / 400.0));
    }

    /** Rounded rating change for a result (1 = win, 0.5 = draw, 0 = loss). */
    public static int delta(int rating, int opponentRating, double outcome) {
        return (int) Math.round(K * (outcome - expected(rating, opponentRating)));
    }
}
