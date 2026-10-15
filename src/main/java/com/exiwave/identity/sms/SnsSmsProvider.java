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
 * task role in production). Delivery to Indian numbers requires the AWS account's SMS origination /
 * DLT registration to be complete; until then SNS rejects the message and this returns false.
 */
public class SnsSmsProvider implements SmsProvider {
    private static final Logger log = LoggerFactory.getLogger(SnsSmsProvider.class);

    private final SnsClient sns;
    private final String senderId;

    public SnsSmsProvider(SnsClient sns, String senderId) {
        this.sns = sns;
        this.senderId = senderId;
    }

    @Override
    public boolean sendOtp(String e164, String code) {
        try {
            Map<String, MessageAttributeValue> attrs = new HashMap<>();
            attrs.put("AWS.SNS.SMS.SMSType",
                    MessageAttributeValue.builder().dataType("String").stringValue("Transactional").build());
            if (senderId != null && !senderId.isBlank()) {
                attrs.put("AWS.SNS.SMS.SenderID",
                        MessageAttributeValue.builder().dataType("String").stringValue(senderId).build());
            }
            sns.publish(PublishRequest.builder()
                    .phoneNumber(e164)
                    .message(code + " is your ExiWave verification code. It expires in 5 minutes.")
                    .messageAttributes(attrs)
                    .build());
            return true;
        } catch (RuntimeException e) {
            // Never leak the code or number; never throw for provider errors (per the port contract).
            log.warn("sns otp send failed: {}", e.getClass().getSimpleName());
            return false;
        }
    }

    @Override
    public String name() {
        return "sns";
    }
}
