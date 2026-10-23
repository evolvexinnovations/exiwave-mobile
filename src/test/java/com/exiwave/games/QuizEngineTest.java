package com.exiwave.games;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.engine.Outcome;
import com.exiwave.games.engine.QuizBank;
import com.exiwave.games.engine.QuizEngine;
import com.exiwave.games.engine.Side;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class QuizEngineTest {
    private final QuizEngine engine = new QuizEngine();
    private final ObjectMapper mapper = new ObjectMapper();

    private static String answer(int q, int pick, int ms) { return "{\"question\":" + q + ",\"pick\":" + pick + ",\"ms\":" + ms + "}"; }

    @Test
    void bankHasFortyQuestionsAcrossFiveLevels() {
        assertThat(QuizBank.ALL).hasSize(40);
        for (int d = 1; d <= 5; d++) { final int dd = d; assertThat(QuizBank.ALL.stream().filter(q -> q.difficulty() == dd).count()).isEqualTo(8); }
        Set<Integer> ids = new HashSet<>();
        for (QuizBank.Question q : QuizBank.ALL) { assertThat(ids.add(q.id())).isTrue(); assertThat(q.options()).hasSize(4); assertThat(q.answer()).isBetween(0, 3); }
        assertThat(QuizBank.difficultyFor(1)).isEqualTo(1);
        assertThat(QuizBank.difficultyFor(4)).isEqualTo(2);
        assertThat(QuizBank.difficultyFor(13)).isEqualTo(5);
        assertThat(QuizBank.difficultyFor(50)).isEqualTo(5);
    }

    @Test
    void speedBonusScoring() {
        assertThat(QuizEngine.points(false, 0)).isZero();
        assertThat(QuizEngine.points(true, 0)).isEqualTo(150);
        assertThat(QuizEngine.points(true, 7_500)).isEqualTo(125);
        assertThat(QuizEngine.points(true, 15_000)).isEqualTo(100);
        assertThat(QuizEngine.points(true, 99_000)).isEqualTo(100);  // clamped
        assertThat(QuizEngine.points(true, -5)).isEqualTo(150);      // clamped
    }

    @Test
    void picksFiveQuestionsOfTheLevelDeterministically() throws Exception {
        String a = engine.initialState(1, 7, 42L);
        String b = engine.initialState(1, 7, 42L);
        assertThat(a).isEqualTo(b);
        JsonNode st = mapper.readTree(a);
        assertThat(st.get("difficulty").asInt()).isEqualTo(3);
        assertThat(st.get("questions")).hasSize(5);
        for (JsonNode q : st.get("questions")) assertThat(QuizBank.byId(q.get("id").asInt()).difficulty()).isEqualTo(3);
    }

    @Test
    void viewHidesAnswersNotYetReachedAndOpponentPicks() throws Exception {
        String s = engine.initialState(1, 1, 1L);
        JsonNode st = mapper.readTree(s);
        int correct0 = st.get("questions").get(0).get("answer").asInt();
        s = engine.apply(s, Side.CHALLENGER, answer(0, correct0, 1000)).stateJson();
        JsonNode mine = mapper.valueToTree(engine.view(s, Side.CHALLENGER));
        assertThat(mine.get("questions").get(0).has("answer")).isTrue();
        assertThat(mine.get("questions").get(1).has("answer")).isFalse();
        assertThat(mine.get("answers").get("challenger")).hasSize(1);
        assertThat(mine.get("progress").get("challenger").asInt()).isEqualTo(1);
        JsonNode theirs = mapper.valueToTree(engine.view(s, Side.OPPONENT));
        assertThat(theirs.get("questions").get(0).has("answer")).isFalse();
        assertThat(theirs.get("answers").get("challenger")).isEmpty();
        assertThat(theirs.get("progress").get("challenger").asInt()).isEqualTo(1);
        assertThat(theirs.get("scores").get("challenger").asInt()).isGreaterThan(0);
    }

    @Test
    void enforcesOrderAndFinishesWhenBothDone() throws Exception {
        String s = engine.initialState(1, 1, 3L);
        JsonNode st = mapper.readTree(s);
        int[] correct = new int[5];
        for (int i = 0; i < 5; i++) correct[i] = st.get("questions").get(i).get("answer").asInt();
        final String s0 = s;
        assertThatThrownBy(() -> engine.apply(s0, Side.CHALLENGER, answer(1, 0, 10))).isInstanceOf(ApiException.class).hasMessageContaining("question 0");
        // challenger: all correct, fast (150 each = 750)
        for (int i = 0; i < 5; i++) s = engine.apply(s, Side.CHALLENGER, answer(i, correct[i], 0)).stateJson();
        assertThat(engine.canAct(s, Side.CHALLENGER)).isFalse();
        assertThat(engine.canAct(s, Side.OPPONENT)).isTrue();
        final String s1 = s;
        assertThatThrownBy(() -> engine.apply(s1, Side.CHALLENGER, answer(0, 0, 10))).hasMessageContaining("answered every");
        // opponent: 3 correct slow (100 each), one wrong, one skipped
        s = engine.apply(s, Side.OPPONENT, answer(0, correct[0], 15_000)).stateJson();
        s = engine.apply(s, Side.OPPONENT, answer(1, correct[1], 15_000)).stateJson();
        s = engine.apply(s, Side.OPPONENT, answer(2, correct[2], 15_000)).stateJson();
        s = engine.apply(s, Side.OPPONENT, answer(3, (correct[3] + 1) % 4, 10)).stateJson();
        Outcome out = engine.apply(s, Side.OPPONENT, answer(4, -1, 15_000));
        assertThat(out.finished()).isTrue();
        assertThat(out.winner()).isEqualTo(Side.CHALLENGER);
        assertThat(out.scoreChallenger()).isEqualTo(750);
        assertThat(out.scoreOpponent()).isEqualTo(300);
        JsonNode fin = mapper.valueToTree(engine.view(out.stateJson(), Side.OPPONENT));
        assertThat(fin.get("questions").get(4).has("answer")).isTrue();     // everything revealed at the end
        assertThat(fin.get("answers").get("challenger")).hasSize(5);
    }

    @Test
    void equalScoresAreADraw() throws Exception {
        String s = engine.initialState(1, 1, 5L);
        for (int i = 0; i < 5; i++) s = engine.apply(s, Side.CHALLENGER, answer(i, -1, 100)).stateJson();
        for (int i = 0; i < 4; i++) s = engine.apply(s, Side.OPPONENT, answer(i, -1, 100)).stateJson();
        Outcome out = engine.apply(s, Side.OPPONENT, answer(4, -1, 100));
        assertThat(out.finished()).isTrue();
        assertThat(out.isDraw()).isTrue();
        assertThat(mapper.readTree(out.stateJson()).get("winner").asText()).isEqualTo("draw");
    }
}
