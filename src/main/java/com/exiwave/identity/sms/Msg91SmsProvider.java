package com.exiwave.identity.sms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * MSG91 (India) OTP SMS through the v5 Flow/Template API.
 *
 * <p>DLT is handled on MSG91's side: the template you create in the MSG91 panel is linked to your
 * DLT-approved content template, Sender ID (header) and Principal Entity ID. The server only sends
 * the template id and the code for the template's variable (e.g. {@code ##otp##} → variable
 * {@code otp}). The auth key comes from configuration (a secret), never from code, and neither the
 * code nor the number is ever logged.
 */
public class Msg91SmsProvider implements SmsProvider {
    private static final Logger log = LoggerFactory.getLogger(Msg91SmsProvider.class);
    public static final String DEFAULT_URL = "https://control.msg91.com/api/v5/flow";

    private final HttpClient http;
    private final ObjectMapper json;
    private final URI url;
    private final String authKey;
    private final String templateId;
    private final String otpVar;

    public Msg91SmsProvider(HttpClient http, ObjectMapper json, String url, String authKey, String templateId, String otpVar) {
        if (authKey == null || authKey.isBlank()) throw new IllegalStateException("EXIWAVE_MSG91_AUTH_KEY is required when exiwave.sms.provider=msg91");
        if (templateId == null || templateId.isBlank()) throw new IllegalStateException("EXIWAVE_MSG91_TEMPLATE_ID is required when exiwave.sms.provider=msg91");
        this.http = http;
        this.json = json;
        this.url = URI.create(url == null || url.isBlank() ? DEFAULT_URL : url.strip());
        this.authKey = authKey.strip();
        this.templateId = templateId.strip();
        this.otpVar = otpVar == null || otpVar.isBlank() ? "otp" : otpVar.strip();
    }

    /** MSG91 wants the number with country code and no "+" (e.g. 919876543210). */
    static String msisdn(String e164) {
        return e164 == null ? "" : e164.replaceAll("[^0-9]", "");
    }

    /** The request body (package-private for tests). */
    Map<String, Object> body(String e164, String code) {
        Map<String, Object> recipient = new LinkedHashMap<>();
        recipient.put("mobiles", msisdn(e164));
        recipient.put(otpVar, code);
        Map<String, Object> b = new LinkedHashMap<>();
        // MSG91 renamed "flow" to "template"; both keys are accepted, so send both for older accounts.
        b.put("template_id", templateId);
        b.put("flow_id", templateId);
        b.put("short_url", "0");
        b.put("recipients", List.of(recipient));
        return b;
    }

    @Override
    public boolean sendOtp(String e164, String code) {
        try {
            HttpRequest req = HttpRequest.newBuilder(url)
                    .timeout(Duration.ofSeconds(10))
                    .header("authkey", authKey)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body(e164, code))))
                    .build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            boolean ok = res.statusCode() / 100 == 2 && isSuccess(res.body());
            if (!ok) log.warn("msg91 otp send refused: http={} type={}", res.statusCode(), typeOf(res.body()));
            return ok;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("msg91 otp send interrupted");
            return false;
        } catch (Exception e) {
            // Never leak the code, number or key; never throw (port contract).
            log.warn("msg91 otp send failed: {}", e.getClass().getSimpleName());
            return false;
        }
    }

    private boolean isSuccess(String body) {
        return "success".equalsIgnoreCase(typeOf(body));
    }

    private String typeOf(String body) {
        try {
            JsonNode n = json.readTree(body == null ? "" : body);
            return n == null ? "" : n.path("type").asText("");
        } catch (Exception e) {
            return "unreadable";
        }
    }

    @Override
    public String name() {
        return "msg91";
    }
}
