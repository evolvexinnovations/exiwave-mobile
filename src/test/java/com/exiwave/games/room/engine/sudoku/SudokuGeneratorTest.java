package com.exiwave.games.room.engine.sudoku;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SudokuGeneratorTest {
    private static boolean validSolution(String g) {
        int[] grid = SudokuGenerator.parse(g);
        for (int i = 0; i < 81; i++) {
            int d = grid[i];
            if (d < 1 || d > 9) return false;
            grid[i] = 0;
            if (!SudokuGenerator.fits(grid, i, d)) return false;
            grid[i] = d;
        }
        return true;
    }

    @Test
    void everyDifficultyYieldsAUniquePuzzleWithTheRightClueCountForManySeeds() {
        int[][] levels = {{SudokuGenerator.EASY_CLUES, 40}, {SudokuGenerator.NORMAL_CLUES, 32}, {SudokuGenerator.HARD_CLUES, 26}};
        for (int[] level : levels) {
            for (long seed = 1; seed <= 30; seed++) {
                SudokuGenerator.Puzzle p = SudokuGenerator.generate(seed * 7919, level[0]);
                assertThat(p.solution()).hasSize(81);
                assertThat(p.givens()).hasSize(81);
                assertThat(validSolution(p.solution())).as("seed %s solution valid", seed).isTrue();
                assertThat(p.clues()).as("seed %s clues at %s", seed, level[1]).isEqualTo(level[1]);
                for (int i = 0; i < 81; i++) assertThat(p.givens().charAt(i) == '0' || p.givens().charAt(i) == p.solution().charAt(i)).isTrue();
                assertThat(SudokuGenerator.countSolutions(SudokuGenerator.parse(p.givens()), 2)).as("seed %s unique", seed).isEqualTo(1);
            }
        }
    }

    @Test
    void seedsAreDeterministicAndDistinct() {
        assertThat(SudokuGenerator.generate(42, 32)).isEqualTo(SudokuGenerator.generate(42, 32));
        assertThat(SudokuGenerator.generate(42, 32).solution()).isNotEqualTo(SudokuGenerator.generate(43, 32).solution());
        assertThat(SudokuGenerator.cluesFor("easy")).isEqualTo(40);
        assertThat(SudokuGenerator.cluesFor("HARD")).isEqualTo(26);
        assertThat(SudokuGenerator.cluesFor(null)).isEqualTo(32);
    }

    @Test
    void solutionCounterSeesAmbiguity() {
        int[] empty = new int[81];
        assertThat(SudokuGenerator.countSolutions(empty, 2)).isEqualTo(2);
        int[] one = SudokuGenerator.parse(SudokuGenerator.generate(5, 32).givens());
        assertThat(SudokuGenerator.countSolutions(one, 5)).isEqualTo(1);
    }
}
