package com.exiwave.games.engine;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

/** Built-in general-knowledge questions, 8 per difficulty 1 (easy) .. 5 (hard). Answers are 0-based option indexes. */
public final class QuizBank {
    private QuizBank() {}

    public record Question(int id, int difficulty, String text, List<String> options, int answer) {}

    private static Question q(int id, int d, String text, int answer, String... options) { return new Question(id, d, text, List.of(options), answer); }

    public static final List<Question> ALL = List.of(
        // ---- level 1
        q(1, 1, "Which planet is known as the Red Planet?", 1, "Venus", "Mars", "Jupiter", "Saturn"),
        q(2, 1, "How many continents are there on Earth?", 2, "5", "6", "7", "8"),
        q(3, 1, "What is the largest ocean?", 3, "Atlantic", "Indian", "Arctic", "Pacific"),
        q(4, 1, "How many days are in a leap year?", 2, "364", "365", "366", "367"),
        q(5, 1, "Which animal is known as the King of the Jungle?", 0, "Lion", "Tiger", "Elephant", "Gorilla"),
        q(6, 1, "What colour do you get by mixing blue and yellow?", 1, "Purple", "Green", "Orange", "Brown"),
        q(7, 1, "How many sides does a hexagon have?", 2, "4", "5", "6", "8"),
        q(8, 1, "Which is the largest mammal?", 3, "Elephant", "Giraffe", "Hippo", "Blue whale"),
        // ---- level 2
        q(9, 2, "Who painted the Mona Lisa?", 2, "Van Gogh", "Picasso", "Leonardo da Vinci", "Monet"),
        q(10, 2, "What is the chemical symbol for gold?", 2, "Go", "Gd", "Au", "Ag"),
        q(11, 2, "Which language has the most native speakers?", 3, "English", "Hindi", "Spanish", "Mandarin Chinese"),
        q(12, 2, "What is the capital of Australia?", 2, "Sydney", "Melbourne", "Canberra", "Perth"),
        q(13, 2, "How many bones are in the adult human body?", 1, "186", "206", "226", "256"),
        q(14, 2, "Which gas do plants absorb from the air?", 1, "Oxygen", "Carbon dioxide", "Nitrogen", "Hydrogen"),
        q(15, 2, "What is the longest river in the world?", 0, "Nile", "Amazon", "Yangtze", "Mississippi"),
        q(16, 2, "In which year did the first human land on the Moon?", 2, "1965", "1967", "1969", "1971"),
        // ---- level 3
        q(17, 3, "What is the smallest prime number?", 1, "1", "2", "3", "5"),
        q(18, 3, "Which element has the atomic number 1?", 0, "Hydrogen", "Helium", "Lithium", "Carbon"),
        q(19, 3, "Who wrote 'Pride and Prejudice'?", 2, "Charlotte Bronte", "Mary Shelley", "Jane Austen", "George Eliot"),
        q(20, 3, "What is the currency of Japan?", 1, "Won", "Yen", "Yuan", "Ringgit"),
        q(21, 3, "Which organ produces insulin?", 2, "Liver", "Kidney", "Pancreas", "Spleen"),
        q(22, 3, "How many strings does a standard violin have?", 1, "3", "4", "5", "6"),
        q(23, 3, "What is the hardest natural substance?", 3, "Quartz", "Steel", "Topaz", "Diamond"),
        q(24, 3, "Which country hosted the 2016 Summer Olympics?", 0, "Brazil", "China", "United Kingdom", "Russia"),
        // ---- level 4
        q(25, 4, "What is the square root of 1,764?", 2, "38", "40", "42", "44"),
        q(26, 4, "Which planet has the most moons?", 1, "Jupiter", "Saturn", "Uranus", "Neptune"),
        q(27, 4, "Who developed the theory of general relativity?", 3, "Isaac Newton", "Niels Bohr", "Max Planck", "Albert Einstein"),
        q(28, 4, "Which is the smallest country in the world by area?", 2, "Monaco", "San Marino", "Vatican City", "Liechtenstein"),
        q(29, 4, "What does 'HTTP' stand for?", 0, "HyperText Transfer Protocol", "High Transfer Text Protocol", "HyperText Transmission Process", "Hyperlink Text Transfer Protocol"),
        q(30, 4, "In which layer of the atmosphere does most weather occur?", 0, "Troposphere", "Stratosphere", "Mesosphere", "Thermosphere"),
        q(31, 4, "Which blood type is the universal donor?", 3, "A+", "AB+", "B-", "O-"),
        q(32, 4, "What is the capital of Canada?", 1, "Toronto", "Ottawa", "Vancouver", "Montreal"),
        // ---- level 5
        q(33, 5, "What is the value of Avogadro's number (approximately)?", 1, "3.14 x 10^8", "6.022 x 10^23", "1.6 x 10^-19", "9.8 x 10^2"),
        q(34, 5, "Which composer wrote 'The Four Seasons'?", 2, "Bach", "Handel", "Vivaldi", "Haydn"),
        q(35, 5, "What is the only mammal capable of true flight?", 0, "Bat", "Flying squirrel", "Colugo", "Sugar glider"),
        q(36, 5, "Which year did the Berlin Wall fall?", 2, "1987", "1988", "1989", "1991"),
        q(37, 5, "In computing, what does 'ACID' guarantee for database transactions?", 3, "Access, Cache, Index, Durability", "Atomicity, Cache, Isolation, Delivery", "Availability, Consistency, Integrity, Durability", "Atomicity, Consistency, Isolation, Durability"),
        q(38, 5, "What is the longest bone in the human body?", 1, "Tibia", "Femur", "Humerus", "Fibula"),
        q(39, 5, "Which ancient wonder stood in Alexandria?", 0, "The Lighthouse (Pharos)", "The Colossus", "The Hanging Gardens", "The Mausoleum"),
        q(40, 5, "What is the derivative of sin(x)?", 2, "-sin(x)", "-cos(x)", "cos(x)", "tan(x)")
    );

    public static Question byId(int id) {
        for (Question q : ALL) if (q.id() == id) return q;
        throw new IllegalArgumentException("No question " + id);
    }

    /** Picks {@code count} distinct questions of the given difficulty (clamped to 1..5), falling back to neighbouring levels if short. */
    public static List<Question> pick(int difficulty, int count, long seed) {
        int d = Math.max(1, Math.min(5, difficulty));
        Random rnd = new Random(seed);
        List<Question> pool = new ArrayList<>(ALL.stream().filter(q -> q.difficulty() == d).toList());
        for (int spread = 1; pool.size() < count && spread <= 4; spread++) {
            final int lo = d - spread, hi = d + spread;
            pool.addAll(ALL.stream().filter(q -> q.difficulty() == lo || q.difficulty() == hi).toList());
        }
        List<Question> out = new ArrayList<>();
        while (out.size() < count && !pool.isEmpty()) out.add(pool.remove(rnd.nextInt(pool.size())));
        return out;
    }

    /** Challenge level (1..50) → question difficulty (1..5). */
    public static int difficultyFor(int level) { return Math.max(1, Math.min(5, 1 + (Math.max(1, level) - 1) / 3)); }
}
