package com.exiwave.games.room.engine.sudoku;

import java.util.SplittableRandom;

/**
 * Seeded Sudoku puzzles with a unique solution. A full grid is built by randomised backtracking, then
 * givens are removed in a random order while the puzzle keeps exactly one solution (counted with a
 * bitmask solver that stops at two) until the wanted clue count is reached. If one removal order gets
 * stuck above the target the pass restarts with a fresh order; the same seed always yields the same puzzle.
 * Grids are 81-character strings, row-major, {@code '0'} for an empty cell.
 */
public final class SudokuGenerator {
    public static final int EASY_CLUES = 40, NORMAL_CLUES = 32, HARD_CLUES = 26;
    private static final int ATTEMPTS = 40;

    /** {@code solution} and the puzzle ({@code givens}) derived from it. */
    public record Puzzle(String solution, String givens) {
        public int clues() { int n = 0; for (int i = 0; i < 81; i++) if (givens.charAt(i) != '0') n++; return n; }
    }

    private SudokuGenerator() {}

    public static int cluesFor(String difficulty) {
        return switch (difficulty == null ? "NORMAL" : difficulty.toUpperCase()) { case "EASY" -> EASY_CLUES; case "HARD" -> HARD_CLUES; default -> NORMAL_CLUES; };
    }

    public static Puzzle generate(long seed, int clues) {
        SplittableRandom rng = new SplittableRandom(seed);
        int[] solution = new int[81];
        fill(solution, 0, rng);
        int[] best = null;
        int bestClues = 82;
        for (int attempt = 0; attempt < ATTEMPTS; attempt++) {
            int[] grid = solution.clone();
            int count = 81;
            int[] order = permutation(rng);
            for (int i = 0; i < 81 && count > clues; i++) {
                int cell = order[i];
                int keep = grid[cell];
                grid[cell] = 0;
                if (countSolutions(grid, 2) == 1) count--; else grid[cell] = keep;
            }
            if (count < bestClues) { bestClues = count; best = grid; }
            if (count == clues) break;
        }
        return new Puzzle(toString(solution), toString(best));
    }

    // ------------------------------------------------------------------ filling

    private static boolean fill(int[] g, int cell, SplittableRandom rng) {
        if (cell == 81) return true;
        if (g[cell] != 0) return fill(g, cell + 1, rng);
        int[] digits = {1, 2, 3, 4, 5, 6, 7, 8, 9};
        for (int i = 8; i > 0; i--) { int j = rng.nextInt(i + 1); int t = digits[i]; digits[i] = digits[j]; digits[j] = t; }
        for (int d : digits) {
            if (!fits(g, cell, d)) continue;
            g[cell] = d;
            if (fill(g, cell + 1, rng)) return true;
            g[cell] = 0;
        }
        return false;
    }

    static boolean fits(int[] g, int cell, int d) {
        int r = cell / 9, c = cell % 9, br = r - r % 3, bc = c - c % 3;
        for (int i = 0; i < 9; i++) {
            if (g[r * 9 + i] == d || g[i * 9 + c] == d) return false;
            if (g[(br + i / 3) * 9 + bc + i % 3] == d) return false;
        }
        return true;
    }

    // ------------------------------------------------------------------ counting

    /** Number of solutions of {@code g}, capped at {@code limit}. */
    public static int countSolutions(int[] g, int limit) {
        int[] rows = new int[9], cols = new int[9], boxes = new int[9];
        for (int i = 0; i < 81; i++) {
            if (g[i] == 0) continue;
            int bit = 1 << g[i];
            rows[i / 9] |= bit; cols[i % 9] |= bit; boxes[box(i)] |= bit;
        }
        return count(g.clone(), rows, cols, boxes, limit);
    }

    private static int count(int[] g, int[] rows, int[] cols, int[] boxes, int limit) {
        int bestCell = -1, bestMask = 0, bestCount = 10;
        for (int i = 0; i < 81; i++) {
            if (g[i] != 0) continue;
            int mask = 0x3FE & ~(rows[i / 9] | cols[i % 9] | boxes[box(i)]);
            int n = Integer.bitCount(mask);
            if (n == 0) return 0;
            if (n < bestCount) { bestCount = n; bestCell = i; bestMask = mask; if (n == 1) break; }
        }
        if (bestCell < 0) return 1;
        int found = 0;
        int r = bestCell / 9, c = bestCell % 9, b = box(bestCell);
        for (int mask = bestMask; mask != 0 && found < limit; mask &= mask - 1) {
            int bit = Integer.lowestOneBit(mask);
            g[bestCell] = Integer.numberOfTrailingZeros(bit);
            rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
            found += count(g, rows, cols, boxes, limit - found);
            rows[r] &= ~bit; cols[c] &= ~bit; boxes[b] &= ~bit;
            g[bestCell] = 0;
        }
        return found;
    }

    static int box(int cell) { return (cell / 27) * 3 + (cell % 9) / 3; }

    // ------------------------------------------------------------------ helpers

    private static int[] permutation(SplittableRandom rng) {
        int[] p = new int[81];
        for (int i = 0; i < 81; i++) p[i] = i;
        for (int i = 80; i > 0; i--) { int j = rng.nextInt(i + 1); int t = p[i]; p[i] = p[j]; p[j] = t; }
        return p;
    }

    public static String toString(int[] g) {
        StringBuilder sb = new StringBuilder(81);
        for (int v : g) sb.append((char) ('0' + v));
        return sb.toString();
    }

    public static int[] parse(String g) {
        int[] out = new int[81];
        for (int i = 0; i < 81; i++) out[i] = g.charAt(i) - '0';
        return out;
    }
}
