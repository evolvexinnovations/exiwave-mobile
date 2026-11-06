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

    @Test
    void bigWorkflowsPayForEachExtra10UnitsAboveWhatLargeIncludes() {
        var x = new PricingService.Extra(60, 14900);
        assertThat(PricingService.size(def(times(60, "SEND_TEXT")), BANDS, x).band().code()).isEqualTo("WF_LARGE");
        assertThat(PricingService.size(def(times(60, "SEND_TEXT")), BANDS, x).band().amountPaise()).isEqualTo(99900);
        var s61 = PricingService.size(def(times(61, "SEND_TEXT")), BANDS, x).band();     // 1 unit over → one block
        assertThat(s61.code()).isEqualTo("WF_LARGE+1");
        assertThat(s61.amountPaise()).isEqualTo(99900 + 14900);
        assertThat(s61.label()).isEqualTo("Large + 10 more units");
        var s70 = PricingService.size(def(times(70, "SEND_TEXT")), BANDS, x).band();
        assertThat(s70.code()).isEqualTo("WF_LARGE+1");
        var s71 = PricingService.size(def(times(71, "SEND_TEXT")), BANDS, x).band();
        assertThat(s71.code()).isEqualTo("WF_LARGE+2");
        assertThat(s71.amountPaise()).isEqualTo(99900 + 2 * 14900);
        // 40 API steps = 120 units → 6 blocks
        assertThat(PricingService.size(def(times(40, "CALL_API")), BANDS, x).band().extra()).isEqualTo(6);
        // bigger always ranks higher, so a growing workflow pays the difference
        assertThat(s71.level()).isGreaterThan(s61.level());
        assertThat(s61.level()).isGreaterThan(BANDS.get(2).level());
        assertThat(BANDS.get(2).level()).isGreaterThan(BANDS.get(1).level());
        // without the rule (or below it) nothing changes
        assertThat(PricingService.size(def(times(200, "SEND_TEXT")), BANDS).band().code()).isEqualTo("WF_LARGE");
        assertThat(PricingService.size(def(times(20, "SEND_TEXT")), BANDS, x).band().code()).isEqualTo("WF_MEDIUM");
    }
}
