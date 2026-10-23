package com.exiwave.games;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.engine.Outcome;
import com.exiwave.games.engine.Side;
import com.exiwave.games.engine.TicTacToeEngine;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class TicTacToeEngineTest {
    private final TicTacToeEngine engine = new TicTacToeEngine();
    private final ObjectMapper mapper = new ObjectMapper();

    private static String cell(int i) { return "{\"cell\":" + i + "}"; }

    private Outcome play(String state, Side by, int cell) { return engine.apply(state, by, cell(cell)); }

    @Test
    void challengerIsXAndStarts() {
        String s = engine.initialState(1, 1, 0);
        assertThat(engine.canAct(s, Side.CHALLENGER)).isTrue();
        assertThat(engine.canAct(s, Side.OPPONENT)).isFalse();
        assertThatThrownBy(() -> play(s, Side.OPPONENT, 0)).isInstanceOf(ApiException.class).hasMessageContaining("Not your turn");
    }

    @Test
    void detectsRowWinAndFinishesBestOfOne() throws Exception {
        String s = engine.initialState(1, 1, 0);
        s = play(s, Side.CHALLENGER, 0).stateJson();
        s = play(s, Side.OPPONENT, 3).stateJson();
        s = play(s, Side.CHALLENGER, 1).stateJson();
        s = play(s, Side.OPPONENT, 4).stateJson();
        Outcome out = play(s, Side.CHALLENGER, 2);
        assertThat(out.finished()).isTrue();
        assertThat(out.winner()).isEqualTo(Side.CHALLENGER);
        assertThat(out.scoreChallenger()).isEqualTo(1);
        assertThat(out.scoreOpponent()).isZero();
        JsonNode st = mapper.readTree(out.stateJson());
        assertThat(st.get("line")).hasSize(3);
        assertThat(st.get("line").get(0).asInt()).isZero();
        assertThat(st.get("winner").asText()).isEqualTo("challenger");
        assertThatThrownBy(() -> play(out.stateJson(), Side.OPPONENT, 5)).hasMessageContaining("over");
    }

    @Test
    void detectsDiagonalAndColumnWins() {
        // diagonal 0,4,8 for X
        String s = engine.initialState(1, 1, 0);
        s = play(s, Side.CHALLENGER, 0).stateJson();
        s = play(s, Side.OPPONENT, 1).stateJson();
        s = play(s, Side.CHALLENGER, 4).stateJson();
        s = play(s, Side.OPPONENT, 2).stateJson();
        assertThat(play(s, Side.CHALLENGER, 8).winner()).isEqualTo(Side.CHALLENGER);
        // column 2,5,8 for O
        s = engine.initialState(1, 1, 0);
        s = play(s, Side.CHALLENGER, 0).stateJson();
        s = play(s, Side.OPPONENT, 2).stateJson();
        s = play(s, Side.CHALLENGER, 1).stateJson();
        s = play(s, Side.OPPONENT, 5).stateJson();
        s = play(s, Side.CHALLENGER, 4).stateJson();
        Outcome o = play(s, Side.OPPONENT, 8);
        assertThat(o.finished()).isTrue();
        assertThat(o.winner()).isEqualTo(Side.OPPONENT);
    }

    @Test
    void fullBoardWithoutLineIsDraw() throws Exception {
        // X O X / X O O / O X X  -> no line
        String s = engine.initialState(1, 1, 0);
        int[][] moves = {{0, 0}, {1, 1}, {2, 0}, {4, 1}, {3, 0}, {5, 1}, {7, 0}, {6, 1}};
        for (int[] m : moves) s = play(s, m[1] == 0 ? Side.CHALLENGER : Side.OPPONENT, m[0]).stateJson();
        Outcome out = play(s, Side.CHALLENGER, 8);
        assertThat(out.finished()).isTrue();
        assertThat(out.isDraw()).isTrue();
        assertThat(mapper.readTree(out.stateJson()).get("wins").get("draws").asInt()).isEqualTo(1);
    }

    @Test
    void rejectsTakenSquareAndBadPayload() {
        String s = play(engine.initialState(1, 1, 0), Side.CHALLENGER, 4).stateJson();
        assertThatThrownBy(() -> play(s, Side.OPPONENT, 4)).hasMessageContaining("taken");
        assertThatThrownBy(() -> engine.apply(s, Side.OPPONENT, "{\"cell\":9}")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> engine.apply(s, Side.OPPONENT, "not json")).isInstanceOf(ApiException.class);
    }

    @Test
    void bestOfThreeNeedsTwoWinsAndAlternatesStarter() throws Exception {
        String s = engine.initialState(3, 1, 0);
        // round 1: X wins top row
        s = play(s, Side.CHALLENGER, 0).stateJson(); s = play(s, Side.OPPONENT, 3).stateJson();
        s = play(s, Side.CHALLENGER, 1).stateJson(); s = play(s, Side.OPPONENT, 4).stateJson();
        Outcome r1 = play(s, Side.CHALLENGER, 2);
        assertThat(r1.finished()).isFalse();
        assertThat(r1.scoreChallenger()).isEqualTo(1);
        // round 2 starts with O (opponent)
        assertThat(engine.canAct(r1.stateJson(), Side.OPPONENT)).isTrue();
        assertThat(engine.canAct(r1.stateJson(), Side.CHALLENGER)).isFalse();
        s = play(r1.stateJson(), Side.OPPONENT, 0).stateJson();
        JsonNode st = mapper.readTree(s);
        assertThat(st.get("round").asInt()).isEqualTo(2);
        assertThat(st.get("board").get(0).asText()).isEqualTo("O");
        assertThat(st.get("board").get(1).isNull()).isTrue();
        // O wins round 2
        s = play(s, Side.CHALLENGER, 3).stateJson(); s = play(s, Side.OPPONENT, 1).stateJson();
        s = play(s, Side.CHALLENGER, 4).stateJson();
        Outcome r2 = play(s, Side.OPPONENT, 2);
        assertThat(r2.finished()).isFalse();
        assertThat(r2.scoreOpponent()).isEqualTo(1);
        // round 3 starts with X; X wins -> match
        s = play(r2.stateJson(), Side.CHALLENGER, 0).stateJson(); s = play(s, Side.OPPONENT, 3).stateJson();
        s = play(s, Side.CHALLENGER, 1).stateJson(); s = play(s, Side.OPPONENT, 4).stateJson();
        Outcome r3 = play(s, Side.CHALLENGER, 2);
        assertThat(r3.finished()).isTrue();
        assertThat(r3.winner()).isEqualTo(Side.CHALLENGER);
        assertThat(r3.scoreChallenger()).isEqualTo(2);
    }
}
