package com.exiwave.it;

import org.junit.jupiter.api.Test;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;

/**
 * 6 Dec (live site): every ExiWave Web send failed with "Not sent" because the browser's CORS preflight for
 * POST /messages/direct asked for the X-Device-Check header and the server didn't allow it.
 */
class CorsWebIT extends AbstractIT {

    private static final String WEB = "https://web.exiwave.org";

    @Test
    void webSendPreflightAllowsTheDeviceCheckHeader() throws Exception {
        for (String path : new String[] {"/api/v1/messages/direct", "/api/v1/messages/group"}) {
            mvc.perform(options(path).header("Origin", WEB)
                            .header("Access-Control-Request-Method", "POST")
                            .header("Access-Control-Request-Headers", "authorization,content-type,x-device-check,x-device-id"))
                    .andExpect(status(200))
                    .andExpect(header().string("Access-Control-Allow-Origin", WEB))
                    .andExpect(header().string("Access-Control-Allow-Headers", org.hamcrest.Matchers.containsStringIgnoringCase("x-device-check")));
        }
    }

    @Test
    void aHeaderTheServerDoesNotKnowIsStillRefused() throws Exception {
        mvc.perform(options("/api/v1/messages/direct").header("Origin", WEB)
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "x-made-up-header"))
                .andExpect(status(403));
    }
}
