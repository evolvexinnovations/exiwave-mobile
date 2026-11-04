package com.exiwave.connect.pricing;

import com.exiwave.connect.pricing.PricingService.Band;
import com.exiwave.connect.workflow.WorkflowDefinition;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

class WorkflowSizeTest {
    static final List<Band> BANDS = List.of(new Band("WF_SMALL", "Small", 10, 19900, 0), new Band("WF_MEDIUM", "Medium", 30, 49900, 1),
            new Band("WF_LARGE", "Large", null, 99900, 2));

    static WorkflowDefinition def(String... types) {
        List<WorkflowDefinition.Node> nodes = new ArrayList<>();
        nodes.add(new WorkflowDefinition.Node("t", "TRIGGER_GREETING", null, null, Map.of(), null, null));
        for (int i = 0; i < types.length; i++) nodes.add(new WorkflowDefinition.Node("n" + i, types[i], null, null, Map.of(), null, null));
        return new WorkflowDefinition(nodes, List.of());
    }
    static String[] times(int n, String t) { String[] a = new String[n]; Arrays.fill(a, t); return a; }

    @Test
    void triggersAreFree_stepsCountOne_systemStepsCountThree() {
        var s = PricingService.size(def("SEND_TEXT", "SERVICE_MENU", "CALL_API", "SEND_EMAIL"), BANDS);
        assertThat(s.steps()).isEqualTo(4);
        assertThat(s.heavySteps()).isEqualTo(2);
        assertThat(s.units()).isEqualTo(8);
        assertThat(s.band().code()).isEqualTo("WF_SMALL");
    }

    @Test
    void bandEdges() {
        assertThat(PricingService.size(def(times(10, "SEND_TEXT")), BANDS).band().code()).isEqualTo("WF_SMALL");
        assertThat(PricingService.size(def(times(11, "SEND_TEXT")), BANDS).band().code()).isEqualTo("WF_MEDIUM");
        assertThat(PricingService.size(def(times(30, "SEND_TEXT")), BANDS).band().code()).isEqualTo("WF_MEDIUM");
        assertThat(PricingService.size(def(times(11, "CALL_API")), BANDS).band().code()).isEqualTo("WF_LARGE");   // 33 units
        assertThat(PricingService.size(def(), BANDS).band().code()).isEqualTo("WF_SMALL");
        assertThat(PricingService.size(null, BANDS).units()).isZero();
    }
}
