package com.exiwave.games.room.engine;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.GameType;
import com.exiwave.games.engine.Json;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.*;

/**
 * Blitz: 2–6 players, {@value #ROUNDS} server-timed rounds of {@value #ROUND_MS} ms with a
 * {@value #INTERMISSION_MS} ms pause between them. Every player gets the same puzzle in a round:
 * LIGHTNING_TAP (tap once the signal turns green after a random 1.5–4 s; early tap = wrong),
 * MEMORY_RUSH (5 symbols shown 3 s, then recalled), BRAIN_BLITZ (arithmetic, 4 options),
 * COLOR_CLASH (stroop: "tap the COLOR" or "tap the WORD"), and FINAL_SHOWDOWN (one of these, double points).
 * <p>Payload: {@code {"round":n,"answer":...,"ms":clientReactionMs}}. One answer per player per round
 * (later ones are ignored). Reaction time = max(client ms, server receive − round open − {@value #LATENCY_ALLOWANCE_MS}),
 * so nobody can claim to be faster than physics allows. Points by rank among correct answers:
 * 5/3/2/1/1/1 (×2 in the final). Ranking: points, then total correct, then fastest average reaction.
 * Puzzles and answers are generated from the seed at init; views only ever carry the public half.
 */
@Component
public class BlitzEngine implements RoomEngine {
    public static final int ROUNDS = 5;
    public static final int ROUND_MS = 12_000;
    public static final int INTERMISSION_MS = 3_000;
    public static final int COUNTDOWN_MS = 3_000;
    public static final int MEMORY_SHOW_MS = 3_000;
    public static final int LATENCY_ALLOWANCE_MS = 350;
    public static final int[] POINTS = {5, 3, 2, 1, 1, 1};
    static final String[] KINDS = {"LIGHTNING_TAP", "MEMORY_RUSH", "BRAIN_BLITZ", "COLOR_CLASH"};
    static final String[] SYMBOLS = {"★", "●", "▲", "■", "♥", "◆", "☀", "☾"};
    static final String[] COLORS = {"RED", "GREEN", "BLUE", "YELLOW"};

    @Override public GameType type() { return GameType.BLITZ; }

    @Override
    public String init(List<Seat> seats, String mode, long seed, Instant now) {
        if (seats.size() < 2 || seats.size() > 6) throw ApiException.badRequest("Blitz needs 2 to 6 players.");
        SplittableRandom rng = new SplittableRandom(seed);
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("seed", seed);
        ArrayNode seatArr = s.putArray("seats");
        ObjectNode scores = s.putObject("scores"), correct = s.putObject("correct"), totalMs = s.putObject("totalMs");
        for (Seat seat : seats) {
            seatArr.add(seat.seat());
            scores.put(String.valueOf(seat.seat()), 0);
            correct.put(String.valueOf(seat.seat()), 0);
            totalMs.put(String.valueOf(seat.seat()), 0);
        }
        s.put("totalRounds", ROUNDS);
        // Rounds 1-4 use each mini-game once in random order; the final doubles one of them.
        List<String> order = new ArrayList<>(Arrays.asList(KINDS));
        Collections.shuffle(order, new Random(rng.nextLong()));
        ArrayNode puzzles = s.putArray("puzzles");
        for (int r = 1; r <= ROUNDS; r++) {
            boolean last = r == ROUNDS;
            String sub = last ? KINDS[rng.nextInt(KINDS.length)] : order.get(r - 1);
            ObjectNode p = puzzles.addObject();
            p.put("round", r);
            p.put("kind", last ? "FINAL_SHOWDOWN" : sub);
            p.put("sub", sub);
            p.put("multiplier", last ? 2 : 1);
            generate(p, sub, rng);
        }
        s.put("round", 1);
        s.put("phase", "COUNTDOWN");
        long opens = now.toEpochMilli() + COUNTDOWN_MS;
        s.put("roundOpensAt", opens);
        s.put("roundEndsAt", opens + ROUND_MS);
        s.putObject("answers");
        s.putArray("roundResults");
        s.putArray("left");
        return Json.write(s);
    }

    private static void generate(ObjectNode p, String kind, SplittableRandom rng) {
        switch (kind) {
            case "LIGHTNING_TAP" -> p.put("greenDelayMs", 1_500 + rng.nextInt(2_501));
            case "MEMORY_RUSH" -> {
                List<String> pool = new ArrayList<>(Arrays.asList(SYMBOLS));
                Collections.shuffle(pool, new Random(rng.nextLong()));
                ArrayNode seq = p.putArray("sequence");
                StringBuilder answer = new StringBuilder();
                for (int i = 0; i < 5; i++) { seq.add(pool.get(i)); answer.append(pool.get(i)); }
                p.put("answer", answer.toString());
            }
            case "BRAIN_BLITZ" -> {
                int a, b, result; String q;
                switch (rng.nextInt(3)) {
                    case 0 -> { a = 10 + rng.nextInt(40); b = 10 + rng.nextInt(40); result = a + b; q = a + " + " + b; }
                    case 1 -> { a = 20 + rng.nextInt(60); b = 1 + rng.nextInt(a - 1); result = a - b; q = a + " − " + b; }
                    default -> { a = 2 + rng.nextInt(11); b = 2 + rng.nextInt(11); result = a * b; q = a + " × " + b; }
                }
                Set<Integer> opts = new LinkedHashSet<>();
                opts.add(result);
                while (opts.size() < 4) { int d = result + (rng.nextInt(21) - 10); if (d >= 0 && d != result) opts.add(d); }
                List<Integer> list = new ArrayList<>(opts);
                Collections.shuffle(list, new Random(rng.nextLong()));
                p.put("question", q);
                ArrayNode options = p.putArray("options");
                list.forEach(options::add);
                p.put("answer", list.indexOf(result));
            }
            case "COLOR_CLASH" -> {
                String word = COLORS[rng.nextInt(COLORS.length)], ink = COLORS[rng.nextInt(COLORS.length)];
                boolean byColor = rng.nextBoolean();
                p.put("word", word);
                p.put("color", ink);
                p.put("rule", byColor ? "COLOR" : "WORD");
                ArrayNode options = p.putArray("options");
                for (String c : COLORS) options.add(c);
                p.put("answer", Arrays.asList(COLORS).indexOf(byColor ? ink : word));
            }
            default -> throw new IllegalStateException(kind);
        }
    }

    // ------------------------------------------------------------------ actions

    @Override
    public String apply(String state, int seat, String payloadJson, Instant now) {
        ObjectNode s = tickNode(Json.read(state), now);
        if (isDone(s)) throw ApiException.invalidState("The match is over.");
        if (contains(s.withArray("left"), seat)) throw ApiException.invalidState("You left this match.");
        ObjectNode p = Json.read(payloadJson);
        int round = Json.requireInt(p, "round", 1, ROUNDS);
        if (!s.path("phase").asText().equals("PLAY") || s.path("round").asInt() != round) throw ApiException.invalidState("Round " + round + " isn't open.");
        ObjectNode answers = s.withObject("answers");
        String key = String.valueOf(seat);
        if (answers.has(key)) return Json.write(s);                       // one answer per round; duplicates ignored
        ObjectNode puzzle = puzzle(s);
        long opens = s.path("roundOpensAt").asLong();
        long nowMs = now.toEpochMilli();
        long clientMs = p.path("ms").canConvertToLong() ? Math.max(0, p.path("ms").asLong()) : 0;
        boolean correct;
        long reference = opens;
        switch (puzzle.path("sub").asText()) {
            case "LIGHTNING_TAP" -> { long green = opens + puzzle.path("greenDelayMs").asLong(); reference = green; correct = nowMs >= green; }
            case "MEMORY_RUSH" -> correct = joined(p.get("answer")).equals(puzzle.path("answer").asText());
            default -> correct = p.path("answer").canConvertToInt() && p.path("answer").asInt() == puzzle.path("answer").asInt();
        }
        long ms = Math.max(clientMs, nowMs - reference - LATENCY_ALLOWANCE_MS);
        ObjectNode a = answers.putObject(key);
        a.put("correct", correct);
        a.put("ms", ms);
        a.set("answer", p.get("answer") == null ? Json.MAPPER.nullNode() : p.get("answer"));
        if (everyoneAnswered(s)) closeRound(s, now);
        return Json.write(s);
    }

    @Override
    public String tick(String state, Instant now) {
        ObjectNode s = Json.read(state);
        String before = Json.write(s);
        String after = Json.write(tickNode(s, now));
        return after.equals(before) ? state : after;
    }

    private ObjectNode tickNode(ObjectNode s, Instant now) {
        long nowMs = now.toEpochMilli();
        for (int guard = 0; guard < ROUNDS * 2 + 2; guard++) {
            String phase = s.path("phase").asText();
            long opens = s.path("roundOpensAt").asLong(), ends = s.path("roundEndsAt").asLong();
            if (phase.equals("DONE")) return s;
            if ((phase.equals("COUNTDOWN") || phase.equals("INTERMISSION")) && nowMs >= opens) { s.put("phase", "PLAY"); continue; }
            if (phase.equals("PLAY")) {
                ObjectNode puzzle = puzzle(s);
                if (puzzle.path("sub").asText().equals("LIGHTNING_TAP") && nowMs >= opens + puzzle.path("greenDelayMs").asLong()) s.put("green", true);
                if (puzzle.path("sub").asText().equals("MEMORY_RUSH") && nowMs >= opens + MEMORY_SHOW_MS) s.put("memoryHidden", true);
                if (nowMs >= ends) { closeRound(s, now); continue; }
            }
            return s;
        }
        return s;
    }

    /** Scores the open round and either opens the intermission for the next one or ends the match. */
    private void closeRound(ObjectNode s, Instant now) {
        ObjectNode puzzle = puzzle(s);
        int multiplier = puzzle.path("multiplier").asInt(1);
        ObjectNode answers = s.withObject("answers");
        List<Map.Entry<String, JsonNode>> correct = new ArrayList<>();
        answers.fields().forEachRemaining(e -> { if (e.getValue().path("correct").asBoolean()) correct.add(e); });
        correct.sort(Comparator.comparingLong((Map.Entry<String, JsonNode> e) -> e.getValue().path("ms").asLong()).thenComparingInt(e -> Integer.parseInt(e.getKey())));
        ObjectNode rr = s.withArray("roundResults").addObject();
        rr.put("round", s.path("round").asInt());
        rr.put("kind", puzzle.path("kind").asText());
        rr.put("sub", puzzle.path("sub").asText());
        ArrayNode results = rr.putArray("results");
        Map<String, Integer> points = new HashMap<>();
        for (int i = 0; i < correct.size(); i++) points.put(correct.get(i).getKey(), POINTS[Math.min(i, POINTS.length - 1)] * multiplier);
        for (JsonNode sn : s.withArray("seats")) {
            String key = sn.asText();
            JsonNode a = answers.get(key);
            int pts = points.getOrDefault(key, 0);
            ObjectNode r = results.addObject();
            r.put("seat", sn.asInt());
            r.put("answered", a != null);
            r.put("correct", a != null && a.path("correct").asBoolean());
            if (a != null) r.put("ms", a.path("ms").asLong());
            r.put("points", pts);
            s.withObject("scores").put(key, s.path("scores").path(key).asInt() + pts);
            if (a != null && a.path("correct").asBoolean()) {
                s.withObject("correct").put(key, s.path("correct").path(key).asInt() + 1);
                s.withObject("totalMs").put(key, s.path("totalMs").path(key).asLong() + a.path("ms").asLong());
            }
        }
        s.putObject("answers");
        s.remove("green");
        s.remove("memoryHidden");
        int round = s.path("round").asInt();
        if (round >= ROUNDS) {
            s.put("phase", "DONE");
            s.put("round", round);
            finish(s);
            return;
        }
        s.put("round", round + 1);
        s.put("phase", "INTERMISSION");
        long opens = now.toEpochMilli() + INTERMISSION_MS;
        s.put("roundOpensAt", opens);
        s.put("roundEndsAt", opens + ROUND_MS);
    }

    private void finish(ObjectNode s) {
        List<Integer> seats = new ArrayList<>();
        s.withArray("seats").forEach(n -> seats.add(n.asInt()));
        Comparator<Integer> byScore = Comparator.comparingInt(x -> -s.path("scores").path(String.valueOf(x)).asInt());
        Comparator<Integer> byCorrect = Comparator.comparingInt(x -> -s.path("correct").path(String.valueOf(x)).asInt());
        Comparator<Integer> byAvgMs = Comparator.comparingDouble(x -> {
            int c = s.path("correct").path(String.valueOf(x)).asInt();
            return c == 0 ? Double.MAX_VALUE : (double) s.path("totalMs").path(String.valueOf(x)).asLong() / c;
        });
        seats.sort(byScore.thenComparing(byCorrect).thenComparing(byAvgMs).thenComparingInt(x -> x));
        ArrayNode ranking = s.putArray("ranking");
        ObjectNode ranks = s.putObject("ranks");
        for (int i = 0; i < seats.size(); i++) { ranking.add(seats.get(i)); ranks.put(String.valueOf(seats.get(i)), i + 1); }
    }

    @Override
    public String leave(String state, int seat, Instant now) {
        ObjectNode s = Json.read(state);
        if (isDone(s) || contains(s.withArray("left"), seat)) return state;
        s.withArray("left").add(seat);
        long activeLeft = 0;
        for (JsonNode sn : s.withArray("seats")) if (!contains(s.withArray("left"), sn.asInt())) activeLeft++;
        if (activeLeft <= 1) {
            // Nobody to compete against: settle now with the points so far (leavers rank last).
            s.put("phase", "DONE");
            finishWithLeavers(s);
        } else if (s.path("phase").asText().equals("PLAY") && everyoneAnswered(s)) {
            closeRound(s, now);
        }
        return Json.write(s);
    }

    private void finishWithLeavers(ObjectNode s) {
        finish(s);
        List<Integer> left = new ArrayList<>();
        s.withArray("left").forEach(n -> left.add(n.asInt()));
        List<Integer> ordered = new ArrayList<>();
        s.withArray("ranking").forEach(n -> { if (!left.contains(n.asInt())) ordered.add(n.asInt()); });
        for (int i = left.size() - 1; i >= 0; i--) ordered.add(left.get(i));
        ArrayNode ranking = s.putArray("ranking");
        ObjectNode ranks = s.putObject("ranks");
        for (int i = 0; i < ordered.size(); i++) { ranking.add(ordered.get(i)); ranks.put(String.valueOf(ordered.get(i)), i + 1); }
    }

    @Override
    public boolean canAct(String state, int seat) {
        ObjectNode s = Json.read(state);
        return s.path("phase").asText().equals("PLAY") && !contains(s.withArray("left"), seat) && !s.path("answers").has(String.valueOf(seat));
    }

    /** Public half of the state: the current puzzle without its answer, only the viewer's own answer. */
    @Override
    public Object view(String state, int seat) {
        ObjectNode s = Json.read(state);
        ObjectNode v = Json.MAPPER.createObjectNode();
        v.put("mySeat", seat);
        v.put("round", s.path("round").asInt());
        v.put("totalRounds", ROUNDS);
        String phase = s.path("phase").asText();
        v.put("phase", phase);
        v.set("seats", s.get("seats"));
        v.set("left", s.get("left"));
        v.put("roundOpensAt", s.path("roundOpensAt").asLong());
        v.put("roundEndsAt", s.path("roundEndsAt").asLong());
        if (!phase.equals("DONE")) {
            ObjectNode puzzle = puzzle(s);
            v.put("kind", puzzle.path("kind").asText());
            if (phase.equals("PLAY")) {
                v.put("sub", puzzle.path("sub").asText());
                ObjectNode pub = v.putObject("puzzle");
                switch (puzzle.path("sub").asText()) {
                    case "LIGHTNING_TAP" -> {
                        boolean green = s.path("green").asBoolean(false);
                        pub.put("green", green);
                        if (green) pub.put("greenAt", s.path("roundOpensAt").asLong() + puzzle.path("greenDelayMs").asLong());
                    }
                    case "MEMORY_RUSH" -> {
                        pub.put("length", puzzle.path("sequence").size());
                        pub.put("showMs", MEMORY_SHOW_MS);
                        if (!s.path("memoryHidden").asBoolean(false)) pub.set("sequence", puzzle.get("sequence"));
                        pub.set("symbols", Json.MAPPER.valueToTree(SYMBOLS));
                    }
                    case "BRAIN_BLITZ" -> { pub.put("question", puzzle.path("question").asText()); pub.set("options", puzzle.get("options")); }
                    case "COLOR_CLASH" -> {
                        pub.put("word", puzzle.path("word").asText()); pub.put("color", puzzle.path("color").asText());
                        pub.put("rule", puzzle.path("rule").asText()); pub.set("options", puzzle.get("options"));
                    }
                    default -> { }
                }
                pub.put("multiplier", puzzle.path("multiplier").asInt(1));
            }
        }
        JsonNode mine = s.path("answers").get(String.valueOf(seat));
        v.set("myAnswer", mine == null ? Json.MAPPER.nullNode() : mine);
        v.set("scores", s.get("scores"));
        v.set("roundResults", s.get("roundResults"));
        if (phase.equals("DONE")) { v.set("ranking", s.get("ranking")); v.set("ranks", s.get("ranks")); }
        return v;
    }

    @Override
    public Optional<Result> result(String state) {
        ObjectNode s = Json.read(state);
        if (!isDone(s)) return Optional.empty();
        List<Integer> ranking = new ArrayList<>();
        s.withArray("ranking").forEach(n -> ranking.add(n.asInt()));
        Map<Integer, Integer> ranks = new LinkedHashMap<>(), scores = new LinkedHashMap<>();
        s.path("ranks").fields().forEachRemaining(e -> ranks.put(Integer.parseInt(e.getKey()), e.getValue().asInt()));
        s.path("scores").fields().forEachRemaining(e -> scores.put(Integer.parseInt(e.getKey()), e.getValue().asInt()));
        return Optional.of(new Result(ranking, ranks, scores));
    }

    // ------------------------------------------------------------------ helpers

    private static ObjectNode puzzle(ObjectNode s) { return (ObjectNode) s.withArray("puzzles").get(s.path("round").asInt() - 1); }
    private static boolean isDone(ObjectNode s) { return s.path("phase").asText().equals("DONE"); }
    private static boolean contains(ArrayNode arr, int v) { for (JsonNode n : arr) if (n.asInt() == v) return true; return false; }

    private static boolean everyoneAnswered(ObjectNode s) {
        for (JsonNode sn : s.withArray("seats")) {
            if (contains(s.withArray("left"), sn.asInt())) continue;
            if (!s.path("answers").has(sn.asText())) return false;
        }
        return true;
    }

    private static String joined(JsonNode answer) {
        if (answer == null || answer.isNull()) return "";
        if (answer.isArray()) { StringBuilder b = new StringBuilder(); answer.forEach(n -> b.append(n.asText())); return b.toString(); }
        return answer.asText().replace(",", "").replace(" ", "");
    }
}
