package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Admin → Pricing: only super administrators change prices; band maximums must stay ordered; every change is audited. */
class PricingIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    @AfterEach
    void restore() {
        jdbc.update("update connect_price set amount_paise = 19900, max_units = 10, label = 'Small workflow' where code = 'WF_SMALL'");
        jdbc.update("update connect_price set amount_paise = 49900, max_units = 30, label = 'Medium workflow' where code = 'WF_MEDIUM'");
        jdbc.update("update connect_price set amount_paise = 99900, max_units = null, label = 'Large workflow' where code = 'WF_LARGE'");
        jdbc.update("update connect_price set amount_paise = 49900 where code = 'TICK_MONTHLY'");
        jdbc.update("update connect_price set amount_paise = 598800 where code = 'TICK_YEARLY'");
        jdbc.update("update connect_price set amount_paise = 14900, max_units = 60 where code = 'XL_PER_10'");
    }

    @Autowired com.exiwave.connect.pricing.PricingService pricing;

    @Test
    void veryBigWorkflowsPayPerExtra10Units_andAdminsSetBothNumbers() throws Exception {
        Session sup = signUp(), user = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        JsonNode p = data(getAs("/api/v1/connect/pricing", user).andReturn());
        assertThat(p.get("extra").get("maxUnits").asInt()).isEqualTo(60);
        assertThat(p.get("extra").get("display").asText()).isEqualTo("₹149/month");
        assertThat(p.get("bands")).hasSize(3);   // the extra rule is not a band

        java.util.List<com.exiwave.connect.workflow.WorkflowDefinition.Node> nodes = new java.util.ArrayList<>();
        nodes.add(new com.exiwave.connect.workflow.WorkflowDefinition.Node("t", "TRIGGER_GREETING", null, null, Map.of(), null, null));
        for (int i = 0; i < 75; i++) nodes.add(new com.exiwave.connect.workflow.WorkflowDefinition.Node("n" + i, "SEND_TEXT", null, null, Map.of(), null, null));
        var big = new com.exiwave.connect.workflow.WorkflowDefinition(nodes, java.util.List.of());
        var band = pricing.size(big).band();
        assertThat(band.code()).isEqualTo("WF_LARGE+2");
        assertThat(band.amountPaise()).isEqualTo(99900 + 2 * 14900);
        assertThat(pricing.band("WF_LARGE+2").orElseThrow().amountPaise()).isEqualTo(band.amountPaise());
        assertThat(pricing.band("WF_MEDIUM+2")).isEmpty();
        assertThat(pricing.band("WF_LARGE+x")).isEmpty();

        assertThat(putJson("/api/v1/admin/pricing/XL_PER_10", sup, Map.of("amountPaise", 19900, "maxUnits", 20)).andReturn().getResponse().getContentAsString())
                .contains("more than 30 units");
        JsonNode changed = data(putJson("/api/v1/admin/pricing/XL_PER_10", sup, Map.of("amountPaise", 19900, "maxUnits", 80)).andReturn());
        assertThat(changed.get("extra").get("maxUnits").asInt()).isEqualTo(80);
        assertThat(pricing.size(big).band().code()).isEqualTo("WF_LARGE");   // 75 units now fit what Large includes
    }

    @Test
    void superAdminsSetPrices_othersCant_andBandsStayOrdered() throws Exception {
        Session sup = signUp(), admin = signUp(), user = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        platformAdmins.save(new PlatformAdmin(admin.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));

        JsonNode p = data(getAs("/api/v1/connect/pricing", user).andReturn());
        assertThat(p.get("tickMonthly").get("amountPaise").asLong()).isEqualTo(49900);
        assertThat(p.get("tickMonthly").get("display").asText()).isEqualTo("₹499/month");
        assertThat(p.get("tickYearly").get("amountPaise").asLong()).isEqualTo(598800);
        assertThat(p.get("bands")).hasSize(3);
        assertThat(p.get("graceDays").asInt()).isEqualTo(3);
        assertThat(p.get("heavyUnits").asInt()).isEqualTo(3);

        assertThat(putJson("/api/v1/admin/pricing/TICK_YEARLY", admin, Map.of("amountPaise", 499900)).andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(putJson("/api/v1/admin/pricing/TICK_YEARLY", user, Map.of("amountPaise", 499900)).andReturn().getResponse().getStatus()).isEqualTo(403);
        JsonNode after = data(putJson("/api/v1/admin/pricing/TICK_YEARLY", sup, Map.of("amountPaise", 499900)).andReturn());
        assertThat(after.get("tickYearly").get("display").asText()).isEqualTo("₹4,999/year");

        // band rules
        assertThat(putJson("/api/v1/admin/pricing/WF_MEDIUM", sup, Map.of("amountPaise", 59900, "maxUnits", 8)).andReturn().getResponse().getContentAsString()).contains("larger than the band before");
        assertThat(putJson("/api/v1/admin/pricing/WF_LARGE", sup, Map.of("amountPaise", 99900, "maxUnits", 80)).andReturn().getResponse().getContentAsString()).contains("no maximum");
        assertThat(putJson("/api/v1/admin/pricing/WF_SMALL", sup, Map.of("amountPaise", 9900)).andReturn().getResponse().getContentAsString()).contains("maximum");
        JsonNode bands = data(putJson("/api/v1/admin/pricing/WF_SMALL", sup, Map.of("amountPaise", 9900, "maxUnits", 12, "label", "Starter workflow")).andReturn()).get("bands");
        assertThat(bands.get(0).get("label").asText()).isEqualTo("Starter workflow");
        assertThat(bands.get(0).get("maxUnits").asInt()).isEqualTo(12);
        assertThat(bands.get(0).get("display").asText()).isEqualTo("₹99/month");

        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'PRICE_UPDATED' and actor_user_id = ?::uuid", Long.class, sup.userId().toString())).isEqualTo(2);
    }
}
