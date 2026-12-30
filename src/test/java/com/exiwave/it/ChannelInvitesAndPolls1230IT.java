package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 30 Dec (web tester rows 52, 56): an invited person sees Accept / Decline on a private channel (not "Request to join");
 * a channel update can be a Poll, a Quiz or a Question.
 */
class ChannelInvitesAndPolls1230IT extends AbstractIT {

    private String channel(Session owner, String policy) throws Exception {
        return data(postJson("/api/v1/channels", owner, Map.of("name", "Ch " + UUID.randomUUID().toString().substring(0, 6), "description", "",
                "followPolicy", policy)).andExpect(status(200)).andReturn()).get("id").asText();
    }

    @Test
    void invitedPerson_acceptsOrDeclines() throws Exception {
        Session owner = signUp(), ana = signUp(), ben = signUp(), stranger = signUp();
        String id = channel(owner, "INVITE");
        postJson("/api/v1/channels/" + id + "/invites", stranger, Map.of("userIds", List.of(ana.userId()))).andExpect(status(403)); // admins only
        JsonNode r = data(postJson("/api/v1/channels/" + id + "/invites", owner, Map.of("userIds", List.of(ana.userId(), ben.userId(), owner.userId()))).andExpect(status(200)).andReturn());
        assertThat(r.get("invited").asInt()).isEqualTo(2);
        JsonNode v = data(getAs("/api/v1/channels/" + id, ana).andExpect(status(200)).andReturn());
        assertThat(v.get("invited").asBoolean()).isTrue();
        assertThat(data(getAs("/api/v1/channels/" + id, stranger).andReturn()).get("invited").asBoolean()).isFalse();

        JsonNode a = data(postJson("/api/v1/channels/" + id + "/invites/accept", ana).andExpect(status(200)).andReturn());
        assertThat(a.get("following").asBoolean()).isTrue();
        assertThat(a.get("invited").asBoolean()).isFalse();
        JsonNode d = data(postJson("/api/v1/channels/" + id + "/invites/decline", ben).andExpect(status(200)).andReturn());
        assertThat(d.get("following").asBoolean()).isFalse();
        assertThat(d.get("invited").asBoolean()).isFalse();
        postJson("/api/v1/channels/" + id + "/invites/accept", ben).andExpect(status(409)); // declined: no longer valid
        postJson("/api/v1/channels/" + id + "/follow", ben).andExpect(status(403));         // still invite only
    }

    @Test
    void pollQuizQuestion() throws Exception {
        Session owner = signUp(), fan = signUp(), fan2 = signUp();
        String id = channel(owner, "EVERYONE");
        postJson("/api/v1/channels/" + id + "/follow", fan).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/follow", fan2).andExpect(status(200));
        postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "", "poll", Map.of("type", "POLL", "question", "Lunch?", "options", List.of("Idli")))).andExpect(status(400));
        String poll = data(postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "", "poll", Map.of("type", "POLL", "question", "Lunch?", "options", List.of("Idli", "Dosa", "Vada"), "multi", true)))
                .andExpect(status(200)).andReturn()).get("id").asText();
        JsonNode p = data(postJson("/api/v1/channels/" + id + "/posts/" + poll + "/vote", fan, Map.of("choices", List.of(0, 2))).andExpect(status(200)).andReturn()).get("poll");
        assertThat(p.get("counts").toString()).isEqualTo("[1,0,1]");
        assertThat(p.get("myChoices").toString()).isEqualTo("[0,2]");
        p = data(postJson("/api/v1/channels/" + id + "/posts/" + poll + "/vote", fan2, Map.of("choices", List.of(1))).andReturn()).get("poll");
        assertThat(p.get("voters").asInt()).isEqualTo(2);

        String quiz = data(postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "", "poll", Map.of("type", "QUIZ", "question", "2+2?", "options", List.of("3", "4"), "correct", 1)))
                .andExpect(status(200)).andReturn()).get("id").asText();
        JsonNode before = null;
        for (JsonNode x : data(getAs("/api/v1/channels/" + id + "/posts", fan).andReturn())) if (x.get("id").asText().equals(quiz)) before = x.get("poll");
        assertThat(before.hasNonNull("correct")).isFalse(); // hidden until you answer
        JsonNode q = data(postJson("/api/v1/channels/" + id + "/posts/" + quiz + "/vote", fan, Map.of("choices", List.of(0))).andExpect(status(200)).andReturn()).get("poll");
        assertThat(q.get("correct").asInt()).isEqualTo(1);
        postJson("/api/v1/channels/" + id + "/posts/" + quiz + "/vote", fan, Map.of("choices", List.of(1))).andExpect(status(409)); // once

        String ask = data(postJson("/api/v1/channels/" + id + "/posts", owner, Map.of("text", "", "poll", Map.of("type", "QUESTION", "question", "What should we post next?")))
                .andExpect(status(200)).andReturn()).get("id").asText();
        JsonNode qa = data(postJson("/api/v1/channels/" + id + "/posts/" + ask + "/vote", fan, Map.of("answer", "More recipes")).andExpect(status(200)).andReturn()).get("poll");
        assertThat(qa.get("myAnswer").asText()).isEqualTo("More recipes");
        getAs("/api/v1/channels/" + id + "/posts/" + ask + "/answers", fan).andExpect(status(403));
        JsonNode answers = data(getAs("/api/v1/channels/" + id + "/posts/" + ask + "/answers", owner).andExpect(status(200)).andReturn());
        assertThat(answers.get(0).get("answer").asText()).isEqualTo("More recipes");
        Session outsider = signUp();
        postJson("/api/v1/channels/" + id + "/posts/" + poll + "/vote", outsider, Map.of("choices", List.of(0))).andExpect(status(403));
    }
}
