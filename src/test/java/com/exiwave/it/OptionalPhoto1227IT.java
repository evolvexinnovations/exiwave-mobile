package com.exiwave.it;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * 27 Dec: the web asks for photos with ?optional=1 and gets 204 (empty) when there is none, instead of a 404 that
 * every browser prints as a red console error. Without the flag the answers are unchanged (the phone).
 */
class OptionalPhoto1227IT extends AbstractIT {

    @Test
    void noPhoto_is404_or204WithOptional_andARealPhotoIsServedEitherWay() throws Exception {
        Session a = signUp(), b = signUp();
        String user = "/api/v1/users/" + a.userId() + "/avatar";
        mvc.perform(auth(get(user), b)).andExpect(status(404));
        var empty = mvc.perform(auth(get(user + "?optional=1"), b)).andExpect(status(204)).andReturn().getResponse();
        assertThat(empty.getContentAsByteArray()).isEmpty();

        mvc.perform(auth(put("/api/v1/users/me/avatar").contentType(MediaType.IMAGE_GIF).content(GifAvatar1223IT.GIF), a)).andExpect(status(200));
        mvc.perform(auth(get(user + "?optional=1"), b)).andExpect(status(200));
        mvc.perform(auth(get(user), b)).andExpect(status(200));
    }

    @Test
    void groupWithoutPhoto_204WithOptional_andNothingRevealedToNonMembers() throws Exception {
        Session a = signUp(), outsider = signUp();
        String groupId = data(postJson("/api/v1/groups", a, Map.of("name", "No photo yet")).andReturn()).path("id").asText();
        String path = "/api/v1/groups/" + groupId + "/avatar";
        mvc.perform(auth(get(path), a)).andExpect(status(404));
        mvc.perform(auth(get(path + "?optional=1"), a)).andExpect(status(204));
        // A non-member got the same 404 as for a group that doesn't exist (the group stays hidden); with the flag they get
        // the same empty 204 as for any group without a photo — still nothing revealed, and never the picture.
        mvc.perform(auth(get(path + "?optional=1"), outsider)).andExpect(status(204));
        mvc.perform(auth(get("/api/v1/groups/" + java.util.UUID.randomUUID() + "/avatar?optional=1"), outsider)).andExpect(status(204));
        mvc.perform(auth(get(path), outsider)).andExpect(status(404));
    }
}
