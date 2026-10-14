package com.exiwave.notifications.push;

import com.exiwave.common.config.ExiWaveProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;

@Configuration
public class PushProviderConfig {
    @Bean
    public PushProvider pushProvider(ExiWaveProperties props) {
        String p = props.push().provider() == null ? "none" : props.push().provider();
        return switch (p) {
            case "expo" -> new ExpoPushProvider(props);
            case "none" -> new PushProvider() {
                public List<PushResult> send(List<PushMessage> batch) {
                    return batch.stream().map(m -> new PushResult(m.outboxId(), Outcome.PERMANENT_FAILURE, null, "no_provider")).toList();
                }
                public String name() { return "none"; }
            };
            default -> throw new IllegalStateException("Unknown push provider: " + p);
        };
    }
}
