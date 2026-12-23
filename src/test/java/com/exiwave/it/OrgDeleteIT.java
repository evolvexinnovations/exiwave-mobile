package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.WorkflowStatus;
import com.exiwave.connect.domain.ConnectRepositories;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** 23 Dec (owner): an organization can be deleted by its owner, with a warning about active subscriptions. */
@TestPropertySource(properties = {"exiwave.connect.engine.enabled=false"})
class OrgDeleteIT extends AbstractIT {
    @Autowired ConnectRepositories.BusinessAccounts businessAccounts;
    @Autowired ConnectRepositories.Workflows workflows;

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    String fail(org.springframework.test.web.servlet.ResultActions r, int status) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(status);
        return res.getResponse().getContentAsString();
    }

    @Test
    void ownerDeletes_afterTypingTheName_andAcknowledgingPaidTime() throws Exception {
        Session owner = signUp(), builder = signUp();
        String name = "Delete Me Traders " + UUID.randomUUID().toString().substring(0, 5);
        String orgId = ok(postJson("/api/v1/connect/register", owner, Map.of("name", name, "industryCode", "RETAIL", "acceptTerms", true))).get("id").asText();
        String o = "/api/v1/connect/orgs/" + orgId;
        String biz = ok(postJson(o + "/business-accounts", owner, Map.of("handle", "dm" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Delete Me", "category", "RETAIL"))).get("id").asText();
        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", "Welcome"))).get("workflow").get("id").asText();
        ok(postJson(o + "/invitations", owner, Map.of("phoneNumber", builder.phone(), "role", "ORG_ADMIN")));
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", builder)).get(0).get("id").asText() + "/accept", builder));

        // nothing paid yet: no subscriptions listed
        assertThat(ok(getAs(o + "/deletion-check", owner)).get("activeSubscriptions")).isEmpty();
        // paid time that hasn't ended: a tick month and a workflow month
        Instant until = Instant.now().plus(Duration.ofDays(20));
        var b = businessAccounts.findById(UUID.fromString(biz)).orElseThrow(); b.setPlan("MONTHLY", until); businessAccounts.save(b);
        var w = workflows.findById(UUID.fromString(wf)).orElseThrow(); w.setPlan("WF_SMALL", until); workflows.save(w);

        // only the owner: an admin can't see the check or delete
        fail(getAs(o + "/deletion-check", builder), 403);
        fail(postJson(o + "/delete", builder, Map.of("confirmName", name, "acknowledgeSubscriptions", true)), 403);

        JsonNode check = ok(getAs(o + "/deletion-check", owner));
        assertThat(check.get("orgName").asText()).isEqualTo(name);
        assertThat(check.get("activeSubscriptions")).hasSize(2);
        assertThat(check.get("activeSubscriptions").toString()).contains("VERIFICATION").contains("WORKFLOW").contains("Welcome");
        assertThat(check.get("members").asInt()).isEqualTo(2);

        // wrong name → refused; right name without acknowledging the paid time → refused, nothing changed
        assertThat(fail(postJson(o + "/delete", owner, Map.of("confirmName", "Something else", "acknowledgeSubscriptions", true)), 400)).contains("name");
        assertThat(fail(postJson(o + "/delete", owner, Map.of("confirmName", name, "acknowledgeSubscriptions", false)), 409)).contains("2 active subscriptions").contains("without a refund");
        ok(getAs(o, owner));

        // name typed (any case) + acknowledged → deleted
        ok(postJson(o + "/delete", owner, Map.of("confirmName", "  " + name.toUpperCase() + " ", "acknowledgeSubscriptions", true)));
        fail(getAs(o, owner), 404);
        fail(getAs(o, builder), 404);
        assertThat(ok(getAs("/api/v1/connect/me", owner)).get("memberships").toString()).doesNotContain(orgId);
        assertThat(workflows.findById(UUID.fromString(wf)).orElseThrow().getStatus()).isEqualTo(WorkflowStatus.ARCHIVED);
        // the records stay (payments / audit / verification history are kept for disputes)
        assertThat(businessAccounts.findById(UUID.fromString(biz))).isPresent();
        // deleting again: it's gone
        fail(postJson(o + "/delete", owner, Map.of("confirmName", name, "acknowledgeSubscriptions", true)), 404);
    }
}
