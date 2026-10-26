package com.exiwave.games.room;

import com.exiwave.games.Elo;
import com.exiwave.games.GameType;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * ELO for tables of 2–6: each player is scored against the average rating of the others. The
 * outcome is linear in finishing place over the distinct places (1st = 1.0, last = 0.0; team-mates share one), so a
 * mid-table finish moves a rating little; when everyone shares one place (a chess draw) each scores 0.5.
 * K = 24 for Ludo and Sudoku (luck / puzzle variance), 32 for Chess (and the retired Blitz).
 */
public final class MultiplayerElo {
    public static final int K_LUDO = 24;
    public static final int K_SUDOKU = 24;
    public static final int K_CHESS = 32;
    public static final int K_BLITZ = 32;
    private MultiplayerElo() {}

    public static int kFor(GameType game) {
        return switch (game) { case LUDO -> K_LUDO; case SUDOKU -> K_SUDOKU; case CHESS -> K_CHESS; default -> K_BLITZ; };
    }

    /** 1.0 for first place, 0.0 for last, linear in between over the number of distinct {@code places}; a lone place scores 1.0. */
    public static double outcome(int rank, int places) {
        if (places <= 1) return 1.0;
        return Math.max(0.0, Math.min(1.0, (places - rank) / (double) (places - 1)));
    }

    public static int delta(int k, int rating, int averageOthers, double outcome) {
        return (int) Math.round(k * (outcome - Elo.expected(rating, averageOthers)));
    }

    /** Rating deltas per seat for the given seat→rating and seat→rank maps. */
    public static Map<Integer, Integer> deltas(int k, Map<Integer, Integer> ratings, Map<Integer, Integer> ranks) {
        Map<Integer, Integer> out = new LinkedHashMap<>();
        int n = ratings.size();
        int places = (int) ranks.values().stream().distinct().count();
        boolean allTied = places <= 1 && n > 1;
        for (var e : ratings.entrySet()) {
            int sum = 0;
            for (var o : ratings.entrySet()) if (!o.getKey().equals(e.getKey())) sum += o.getValue();
            int avg = n > 1 ? Math.round(sum / (float) (n - 1)) : e.getValue();
            double outcome = allTied ? 0.5 : outcome(ranks.getOrDefault(e.getKey(), places), places);
            out.put(e.getKey(), delta(k, e.getValue(), avg, outcome));
        }
        return out;
    }
}
