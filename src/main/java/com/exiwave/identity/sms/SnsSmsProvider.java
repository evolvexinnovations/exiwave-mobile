package com.exiwave.identity.sms;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import software.amazon.awssdk.services.sns.SnsClient;
import software.amazon.awssdk.services.sns.model.MessageAttributeValue;
import software.amazon.awssdk.services.sns.model.PublishRequest;

import java.util.HashMap;
import java.util.Map;

/**
 * AWS SNS transactional SMS. Region and credentials come from the default provider chain (the ECS
 * task role in production).
 *
 * <p>India (TRAI/DLT): delivery to Indian numbers requires the message to carry the sender's
 * DLT registration — the Principal Entity Id and the approved Content Template Id — alongside the
 * registered Sender Id (Header). These are passed as the {@code AWS.MM.SMS.*} message attributes.
 * The {@link #sendOtp} message text MUST match the registered DLT template exactly (same wording,
 * with the code in the variable slot), or the operator rejects it. Until the Entity/Template Ids are
 * configured and DLT registration is live, SNS rejects India-bound messages and this returns false.
 */
public class SnsSmsProvider implements SmsProvider {
    private static final Logger log = LoggerFactory.getLogger(SnsSmsProvider.class);

    private final SnsClient sns;
    private final String senderId;
    private final String entityId;
    private final String templateId;
    private final String otpTemplate;

    /** Default DLT variable marker; any DLT placeholder such as {#number#} or {#alphanumeric#} also works. */
    public static final String VAR = "{#var#}";
    /** A DLT template variable: {#var#}, {#number#}, {#alphanumeric#}, {#url#}, ... */
    static final java.util.regex.Pattern DLT_VAR = java.util.regex.Pattern.compile("\\{#[a-zA-Z]+#\\}");
    public static final String DEFAULT_OTP_TEMPLATE = VAR + " is your ExiWave verification code. It expires in 5 minutes.";

    public SnsSmsProvider(SnsClient sns, String senderId, String entityId, String templateId) {
        this(sns, senderId, entityId, templateId, null);
    }

    public SnsSmsProvider(SnsClient sns, String senderId, String entityId, String templateId, String otpTemplate) {
        this.sns = sns;
        this.senderId = senderId;
        this.entityId = entityId;
        this.templateId = templateId;
        String t = otpTemplate == null || otpTemplate.isBlank() ? DEFAULT_OTP_TEMPLATE : otpTemplate.strip();
        if (!DLT_VAR.matcher(t).find()) throw new IllegalStateException("exiwave.sms.otp-template must contain a DLT variable such as {#number#} where the code goes");
        this.otpTemplate = t;
    }

    /** The exact SMS body: the approved template with the code in its (first) DLT variable slot. */
    String render(String code) {
        return DLT_VAR.matcher(otpTemplate).replaceFirst(java.util.regex.Matcher.quoteReplacement(code));
    }

    @Override
    public boolean sendOtp(String e164, String code) {
        try {
            Map<String, MessageAttributeValue> attrs = new HashMap<>();
            attrs.put("AWS.SNS.SMS.SMSType", stringAttr("Transactional"));
            putIfPresent(attrs, "AWS.SNS.SMS.SenderID", senderId);
            // India DLT headers. Harmless for other countries; required for India delivery.
            putIfPresent(attrs, "AWS.MM.SMS.EntityId", entityId);
            putIfPresent(attrs, "AWS.MM.SMS.TemplateId", templateId);

            sns.publish(PublishRequest.builder()
                    .phoneNumber(e164)
                    // Must match the registered DLT content template exactly (variable = the code).
                    .message(render(code))
                    .messageAttributes(attrs)
                    .build());
            return true;
        } catch (RuntimeException e) {
            // Never leak the code or number; never throw for provider errors (per the port contract).
            log.warn("sns otp send failed: {}", e.getClass().getSimpleName());
            return false;
        }
    }

    private static void putIfPresent(Map<String, MessageAttributeValue> attrs, String key, String value) {
        if (value != null && !value.isBlank()) attrs.put(key, stringAttr(value));
    }

    private static MessageAttributeValue stringAttr(String value) {
        return MessageAttributeValue.builder().dataType("String").stringValue(value).build();
    }

    @Override
    public String name() {
        return "sns";
    }
}
