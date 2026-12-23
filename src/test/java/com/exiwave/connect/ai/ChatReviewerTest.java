package com.exiwave.connect.ai;

import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowDefinition.Edge;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** 23 Dec: "Review my chat" finds what loses customers — first of all the Evolve X lead chat's Not now → Main menu loop. */
class ChatReviewerTest {

    private final List<Node> nodes = new ArrayList<>();
    private final List<Edge> edges = new ArrayList<>();

    private void n(String id, String type, Map<String, Object> cfg) { nodes.add(new Node(id, type, id, null, cfg, null, null)); }
    private void e(String s, String port, String t) { edges.add(new Edge(s + "-" + port + "-" + t, s, t, port)); }
    private ChatReviewer.Review review() { return ChatReviewer.review(new WorkflowDefinition(nodes, edges)); }
    private static Set<String> codes(ChatReviewer.Review r) { Set<String> s = new TreeSet<>(); r.findings().forEach(f -> s.add(f.code())); return s; }

    /** The shape of the live Evolve X Innovations chat (v2): questions first, pitch with Yes / Not now, goodbyes with Main menu. */
    private void leadChat(boolean fixed) {
        n("greet", "TRIGGER_GREETING", Map.of("entry", true));
        n("welcome", "SEND_TEXT", Map.of("text", fixed ? "Hello! 🔒 We use your details only to contact you about our products." : "Hello! Welcome."));
        n("q_name", "USER_INPUT", Map.of("prompt", "Your name?", "variable", "name", "inputType", "TEXT"));
        n("q_phone", "USER_INPUT", Map.of("prompt", "Your mobile?", "variable", "mobile", "inputType", "PHONE"));
        n("q_email", "USER_INPUT", Map.of("prompt", "Your email?", "variable", "email", "inputType", "EMAIL"));
        n("bad", "END_CONVERSATION", Map.of("text", "Say Hi to start again", "offerMenu", false));
        n("ask", "BUTTON_MENU", Map.of("text", "Want a free demo?", "buttons", List.of(Map.of("id", "interested", "label", "Book my free demo"), Map.of("id", "notnow", "label", "Not now"))));
        n("lead", "CREATE_REVIEW_TASK", Map.of("title", "New lead"));
        n("notify", "SEND_NOTIFICATION", Map.of("recipient", "u", "title", "t", "message", "m"));
        n("lost_task", "CREATE_REVIEW_TASK", Map.of("title", "Visitor", "priority", "LOW"));
        n("lost", "END_CONVERSATION", fixed ? Map.of("text", "Here's what else we build: www.exitracker.com", "offerMenu", false) : Map.of("text", "No worries! Say Hi anytime.", "offerMenu", true));
        n("done", "END_CONVERSATION", Map.of("text", "Done!", "offerMenu", !fixed));
        e("greet", "out", "welcome"); e("welcome", "out", "q_name"); e("q_name", "out", "q_phone"); e("q_phone", "out", "q_email"); e("q_email", "out", "ask");
        for (String q : List.of("q_name", "q_phone", "q_email")) e(q, "invalid", "bad");
        e("ask", "interested", "lead"); e("ask", "notnow", "lost_task"); e("ask", "other", "lost_task");
        e("lead", "out", "notify"); e("lead", "error", "notify"); e("notify", "out", "done"); e("notify", "error", "done");
        e("lost_task", "out", "lost"); e("lost_task", "error", "lost");
    }

    @Test
    void findsTheNotNowLoopOnTheLiveLeadChat() {
        leadChat(false);
        ChatReviewer.Review r = review();
        assertThat(codes(r)).contains("RESTARTS_QUESTIONS", "DECLINE_DEAD_END", "NO_PRIVACY_NOTE");
        ChatReviewer.Finding loop = r.findings().stream().filter(f -> f.code().equals("RESTARTS_QUESTIONS")).findFirst().orElseThrow();
        assertThat(loop.level()).isEqualTo(ChatReviewer.Level.PROBLEM);
        assertThat(loop.detail()).contains("3 questions");
        assertThat(r.findings().get(0).level()).isEqualTo(ChatReviewer.Level.PROBLEM);   // problems first
        assertThat(r.paths()).isGreaterThan(5);
        assertThat(r.summary()).contains("lose customers");
    }

    @Test
    void theFixedChatIsClean() {
        leadChat(true);
        ChatReviewer.Review r = review();
        assertThat(r.findings()).isEmpty();
        assertThat(r.summary()).startsWith("Looks good");
    }

    @Test
    void leadWithoutNotificationLongMessageNoQuestionAndSilentEnd() {
        n("greet", "TRIGGER_GREETING", Map.of());
        n("menu", "BUTTON_MENU", Map.of("text", "x".repeat(700), "buttons", List.of(Map.of("id", "a", "label", "Book"))));
        n("task", "CREATE_REVIEW_TASK", Map.of("title", "Booking"));
        e("greet", "out", "menu"); e("menu", "a", "task");
        Set<String> c = codes(review());
        assertThat(c).contains("LEAD_NOT_NOTIFIED", "LONG_MESSAGE", "NO_QUESTION", "NO_GOODBYE", "UNHANDLED_REPLY");
    }

    @Test
    void manyQuestionsFirst() {
        n("greet", "TRIGGER_GREETING", Map.of());
        String prev = "greet";
        for (int i = 0; i < 4; i++) { n("q" + i, "USER_INPUT", Map.of("prompt", "Q" + i + "?", "variable", "v" + i)); e(prev, "out", "q" + i); e("q" + i, "invalid", "end"); prev = "q" + i; }
        n("end", "END_CONVERSATION", Map.of("text", "Thanks"));
        e(prev, "out", "end");
        assertThat(codes(review())).contains("MANY_QUESTIONS_FIRST");
    }

    @Test
    void notAChatWorkflow() {
        n("t", "TRIGGER_MANUAL", Map.of());
        ChatReviewer.Review r = review();
        assertThat(r.findings()).isEmpty();
        assertThat(r.summary()).contains("chat workflows");
    }
}
