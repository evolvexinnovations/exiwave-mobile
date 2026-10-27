package com.exiwave.identity.sms;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import software.amazon.awssdk.services.sns.SnsClient;
import software.amazon.awssdk.services.sns.model.PublishRequest;
import software.amazon.awssdk.services.sns.model.PublishResponse;
import software.amazon.awssdk.services.sns.model.SnsException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** DLT (India) wiring of the SNS OTP sender: exact template text + PEID/template/header attributes. Dummy ids only. */
class SnsSmsProviderTest {
    private static final String PE = "1200000000000000001";
    private static final String TPL = "1200000000000000002";

    private PublishRequest send(SnsSmsProvider p, String number, String code, SnsClient sns) {
        assertThat(p.sendOtp(number, code)).isTrue();
        ArgumentCaptor<PublishRequest> c = ArgumentCaptor.forClass(PublishRequest.class);
        verify(sns).publish(c.capture());
        return c.getValue();
    }

    @Test
    void sendsDltAttributes_andConfiguredTemplateText() {
        SnsClient sns = mock(SnsClient.class);
        when(sns.publish(any(PublishRequest.class))).thenReturn(PublishResponse.builder().messageId("m").build());
        var p = new SnsSmsProvider(sns, "EXIWVE", PE, TPL, "  Your ExiWave OTP is {#var#}. Do not share it with anyone.  ");
        PublishRequest r = send(p, "+919000000001", "482913", sns);
        assertThat(r.message()).isEqualTo("Your ExiWave OTP is 482913. Do not share it with anyone.");
        assertThat(r.phoneNumber()).isEqualTo("+919000000001");
        assertThat(r.messageAttributes().get("AWS.SNS.SMS.SMSType").stringValue()).isEqualTo("Transactional");
        assertThat(r.messageAttributes().get("AWS.SNS.SMS.SenderID").stringValue()).isEqualTo("EXIWVE");
        assertThat(r.messageAttributes().get("AWS.MM.SMS.EntityId").stringValue()).isEqualTo(PE);
        assertThat(r.messageAttributes().get("AWS.MM.SMS.TemplateId").stringValue()).isEqualTo(TPL);
    }

    @Test
    void blankTemplate_usesDefaultWording_andBlankIdsAreOmitted() {
        SnsClient sns = mock(SnsClient.class);
        var p = new SnsSmsProvider(sns, "", null, " ", null);
        PublishRequest r = send(p, "+15550000000", "111222", sns);
        assertThat(r.message()).isEqualTo("111222 is your ExiWave verification code. It expires in 5 minutes.");
        assertThat(r.messageAttributes()).containsOnlyKeys("AWS.SNS.SMS.SMSType");
    }

    @Test
    void approvedJioTemplate_withNumberVariable_rendersExactly() {
        SnsClient sns = mock(SnsClient.class);
        // The exact approved TrueConnect content (note the two spaces after the variable).
        String approved = "{#number#}  is your ExiWave verification code. Valid for 5 minutes. Do not share it with anyone. - Evolve X Innovations";
        var p = new SnsSmsProvider(sns, "EXIWVE", PE, TPL, approved);
        PublishRequest r = send(p, "+919000000001", "482913", sns);
        assertThat(r.message()).isEqualTo("482913  is your ExiWave verification code. Valid for 5 minutes. Do not share it with anyone. - Evolve X Innovations");
    }

    @Test
    void codeWithDollarSign_isInsertedLiterally() {
        SnsClient sns = mock(SnsClient.class);
        var p = new SnsSmsProvider(sns, "", null, null, "Code {#alphanumeric#} ok");
        assertThat(send(p, "+15550000000", "$1a", sns).message()).isEqualTo("Code $1a ok");
    }

    @Test
    void templateWithoutVariable_failsFastAtStartup() {
        assertThatThrownBy(() -> new SnsSmsProvider(mock(SnsClient.class), "EXIWVE", PE, TPL, "Your code is 123"))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void providerError_returnsFalse_neverThrows() {
        SnsClient sns = mock(SnsClient.class);
        when(sns.publish(any(PublishRequest.class))).thenThrow(SnsException.builder().message("denied").build());
        assertThat(new SnsSmsProvider(sns, "EXIWVE", PE, TPL).sendOtp("+919000000001", "123456")).isFalse();
    }
}
