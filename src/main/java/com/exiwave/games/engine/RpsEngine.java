package com.exiwave.games.engine;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.GameType;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.util.Set;

/**
 * Rock-paper-scissors, best-of-N. Both players submit a hand for the current round; the round is
 * resolved (revealed) once both are in. Tied rounds are replayed and do not count towards best-of.
 * A player's pending hand is hidden from the other side ("HIDDEN"). Move payload: {"hand":"rock"|"paper"|"scissors"}.
 */
@Component
public class RpsEngine implements GameEngine {
    static final Set<String> HANDS = Set.of("rock", "paper", "scissors");

    @Override public GameType type() { return GameType.RPS; }

    @Override
    public String initialState(int bestOf, int level, long seed) {
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("bestOf", bestOf);
        s.put("round", 1);
        ObjectNode picks = s.putObject("picks");
        picks.putNull("challenger"); picks.putNull("opponent");
        s.putNull("lastRound");
        s.putArray("history");
        ObjectNode wins = s.putObject("wins");
        wins.put("challenger", 0); wins.put("opponent", 0); wins.put("draws", 0);
        s.put("finished", false);
        s.putNull("winner");
        return Json.write(s);
    }

    /** Returns the winning side, or null for a tie. */
    public static Side resolve(String challengerHand, String opponentHand) {
        if (challengerHand.equals(opponentHand)) return null;
        boolean challengerWins = switch (challengerHand) {
            case "rock" -> opponentHand.equals("scissors");
            case "paper" -> opponentHand.equals("rock");
            case "scissors" -> opponentHand.equals("paper");
            default -> throw ApiException.badRequest("Unknown hand.");
        };
        return challengerWins ? Side.CHALLENGER : Side.OPPONENT;
    }

    @Override
    public boolean canAct(String stateJson, Side side) {
        ObjectNode s = Json.read(stateJson);
        return !s.path("finished").asBoolean() && s.path("picks").path(side.key()).isNull();
    }

    @Override
    public Outcome apply(String stateJson, Side by, String payloadJson) {
        ObjectNode s = Json.read(stateJson);
        if (s.path("finished").asBoolean()) throw ApiException.invalidState("The match is over.");
        String hand = Json.read(payloadJson).path("hand").asText("").toLowerCase();
        if (!HANDS.contains(hand)) throw ApiException.badRequest("Hand must be rock, paper or scissors.");
        ObjectNode picks = (ObjectNode) s.get("picks");
        if (!picks.path(by.key()).isNull()) throw ApiException.invalidState("You already played this round.");
        picks.put(by.key(), hand);

        ObjectNode wins = (ObjectNode) s.get("wins");
        String other = picks.path(by.opposite().key()).asText(null);
        if (other != null) {
            String ch = picks.path("challenger").asText(), op = picks.path("opponent").asText();
            Side w = resolve(ch, op);
            ObjectNode last = Json.MAPPER.createObjectNode();
            last.put("round", s.path("round").asInt());
            last.put("challenger", ch);
            last.put("opponent", op);
            last.put("winner", w == null ? "draw" : w.key());
            s.set("lastRound", last);
            ((ArrayNode) s.get("history")).add(last.deepCopy());
            if (w == null) wins.put("draws", wins.path("draws").asInt() + 1);
            else wins.put(w.key(), wins.path(w.key()).asInt() + 1);
            picks.putNull("challenger"); picks.putNull("opponent");
            s.put("round", s.path("round").asInt() + 1);
        }

        int c = wins.path("challenger").asInt(), o = wins.path("opponent").asInt();
        int needed = s.path("bestOf").asInt(1) / 2 + 1;
        boolean finished = c >= needed || o >= needed;
        Side winner = null;
        if (finished) {
            winner = c > o ? Side.CHALLENGER : Side.OPPONENT;
            s.put("finished", true);
            s.put("winner", winner.key());
        }
        return new Outcome(Json.write(s), finished, winner, c, o);
    }

    @Override
    public Object view(String stateJson, Side viewer) {
        ObjectNode s = Json.read(stateJson);
        ObjectNode picks = (ObjectNode) s.get("picks");
        String otherKey = viewer.opposite().key();
        if (!picks.path(otherKey).isNull()) picks.put(otherKey, "HIDDEN");
        return s;
    }
}
