package com.exiwave.games.engine;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.GameType;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

/**
 * Quiz duel: both players answer the same {@value #QUESTIONS} questions (difficulty from the challenge
 * level), independently and in order. A correct answer scores {@value #BASE_POINTS} plus a speed bonus of
 * up to {@value #MAX_SPEED_BONUS} (linear in time left out of {@value #TIME_LIMIT_MS} ms). The match ends
 * when both have answered everything; higher total wins. Move payload: {"question": i, "pick": 0..3 (-1 = no answer), "ms": elapsed}.
 */
@Component
public class QuizEngine implements GameEngine {
    public static final int QUESTIONS = 5;
    public static final int BASE_POINTS = 100;
    public static final int MAX_SPEED_BONUS = 50;
    public static final int TIME_LIMIT_MS = 15_000;

    @Override public GameType type() { return GameType.QUIZ; }

    @Override
    public String initialState(int bestOf, int level, long seed) {
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("level", level);
        int difficulty = QuizBank.difficultyFor(level);
        s.put("difficulty", difficulty);
        s.put("timeLimitMs", TIME_LIMIT_MS);
        ArrayNode qs = s.putArray("questions");
        for (QuizBank.Question q : QuizBank.pick(difficulty, QUESTIONS, seed)) {
            ObjectNode n = qs.addObject();
            n.put("id", q.id());
            n.put("text", q.text());
            ArrayNode opts = n.putArray("options");
            q.options().forEach(opts::add);
            n.put("answer", q.answer());
        }
        ObjectNode answers = s.putObject("answers");
        answers.putArray("challenger"); answers.putArray("opponent");
        ObjectNode scores = s.putObject("scores");
        scores.put("challenger", 0); scores.put("opponent", 0);
        s.put("finished", false);
        s.putNull("winner");
        return Json.write(s);
    }

    /** Points for one answer. */
    public static int points(boolean correct, int ms) {
        if (!correct) return 0;
        int clamped = Math.max(0, Math.min(TIME_LIMIT_MS, ms));
        return BASE_POINTS + (int) Math.round(MAX_SPEED_BONUS * (1.0 - (double) clamped / TIME_LIMIT_MS));
    }

    @Override
    public boolean canAct(String stateJson, Side side) {
        ObjectNode s = Json.read(stateJson);
        return !s.path("finished").asBoolean() && s.path("answers").path(side.key()).size() < s.path("questions").size();
    }

    @Override
    public Outcome apply(String stateJson, Side by, String payloadJson) {
        ObjectNode s = Json.read(stateJson);
        if (s.path("finished").asBoolean()) throw ApiException.invalidState("The match is over.");
        ObjectNode move = Json.read(payloadJson);
        ArrayNode questions = (ArrayNode) s.get("questions");
        ArrayNode mine = (ArrayNode) s.get("answers").get(by.key());
        if (mine.size() >= questions.size()) throw ApiException.invalidState("You have answered every question.");
        int idx = Json.requireInt(move, "question", 0, questions.size() - 1);
        if (idx != mine.size()) throw ApiException.invalidState("Answer question " + mine.size() + " next.");
        int pick = Json.requireInt(move, "pick", -1, 3);
        int ms = move.path("ms").canConvertToInt() ? Math.max(0, Math.min(TIME_LIMIT_MS, move.path("ms").asInt())) : TIME_LIMIT_MS;
        boolean correct = pick >= 0 && pick == questions.get(idx).path("answer").asInt();
        int pts = points(correct, ms);
        ObjectNode a = mine.addObject();
        a.put("q", idx); a.put("pick", pick); a.put("ms", ms); a.put("correct", correct); a.put("points", pts);
        ObjectNode scores = (ObjectNode) s.get("scores");
        scores.put(by.key(), scores.path(by.key()).asInt() + pts);

        int c = scores.path("challenger").asInt(), o = scores.path("opponent").asInt();
        boolean bothDone = s.path("answers").path("challenger").size() >= questions.size() && s.path("answers").path("opponent").size() >= questions.size();
        Side winner = null;
        if (bothDone) {
            winner = c > o ? Side.CHALLENGER : o > c ? Side.OPPONENT : null;
            s.put("finished", true);
            if (winner == null) s.put("winner", "draw"); else s.put("winner", winner.key());
        }
        return new Outcome(Json.write(s), bothDone, winner, c, o);
    }

    /** Hides answers the viewer hasn't reached yet and the other player's picks (progress and score stay visible). */
    @Override
    public Object view(String stateJson, Side viewer) {
        ObjectNode s = Json.read(stateJson);
        boolean finished = s.path("finished").asBoolean();
        int answered = s.path("answers").path(viewer.key()).size();
        ArrayNode questions = (ArrayNode) s.get("questions");
        for (int i = 0; i < questions.size(); i++) {
            if (!finished && i >= answered) ((ObjectNode) questions.get(i)).remove("answer");
        }
        ObjectNode progress = s.putObject("progress");
        progress.put("challenger", s.path("answers").path("challenger").size());
        progress.put("opponent", s.path("answers").path("opponent").size());
        if (!finished) {
            ObjectNode answers = (ObjectNode) s.get("answers");
            answers.putArray(viewer.opposite().key());
        }
        return s;
    }

    static JsonNode question(ObjectNode s, int i) { return s.get("questions").get(i); }
}
