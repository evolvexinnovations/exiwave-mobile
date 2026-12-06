package com.exiwave.realtime;

import com.exiwave.common.config.ExiWaveProperties;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.handler.WebSocketHandlerDecoratorFactory;

/**
 * STOMP over a native WebSocket at {@code /ws} (no SockJS), the same transport the ExiWave mobile
 * client already speaks. Authentication happens on the STOMP CONNECT frame, not the HTTP upgrade,
 * because React Native cannot set arbitrary headers on the upgrade reliably; the Origin header is
 * still validated against the allow-list.
 *
 * Destinations: clients subscribe only to {@code /user/queue/events}; they publish to {@code /app/**}.
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {
    private final ExiWaveProperties props;
    private final StompAuthInterceptor auth;
    private final ThreadPoolTaskScheduler scheduler;
    private final WebSocketSessionRegistry sessionRegistry;

    public WebSocketConfig(ExiWaveProperties props, StompAuthInterceptor auth,
                           @Qualifier("taskScheduler") ThreadPoolTaskScheduler scheduler,
                           WebSocketSessionRegistry sessionRegistry) {
        this.props = props;
        this.auth = auth;
        this.scheduler = scheduler;
        this.sessionRegistry = sessionRegistry;
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.setErrorHandler(new RootCauseStompErrorHandler());
        java.util.List<String> patterns = new java.util.ArrayList<>(props.security().allowedOrigins());
        patterns.add("http://localhost:*");
        patterns.add("https://*.exiwave.org");
        patterns.add("https://exiwave.org");
        registry.addEndpoint("/ws").setAllowedOriginPatterns(patterns.toArray(String[]::new));
    }

    /** ERROR frames carry our user-safe reason (e.g. "Your session is no longer valid.") instead of the channel wrapper text. */
    static final class RootCauseStompErrorHandler extends org.springframework.web.socket.messaging.StompSubProtocolErrorHandler {
        @Override
        public org.springframework.messaging.Message<byte[]> handleClientMessageProcessingError(
                org.springframework.messaging.Message<byte[]> clientMessage, Throwable ex) {
            Throwable root = ex;
            while (root.getCause() != null && root.getCause() != root) root = root.getCause();
            return super.handleClientMessageProcessingError(clientMessage, new IllegalStateException(root.getMessage(), ex));
        }
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.setApplicationDestinationPrefixes("/app");
        registry.setUserDestinationPrefix("/user");
        registry.enableSimpleBroker("/queue")
                .setHeartbeatValue(new long[]{20000, 20000})
                .setTaskScheduler(scheduler);
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(auth);
        registration.taskExecutor().corePoolSize(4).maxPoolSize(16).queueCapacity(2000);
    }

    @Override
    public void configureClientOutboundChannel(ChannelRegistration registration) {
        registration.taskExecutor().corePoolSize(4).maxPoolSize(16).queueCapacity(5000);
    }

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
        registration.setMessageSizeLimit(128 * 1024)      // one envelope plus headers
                .setSendBufferSizeLimit(2 * 1024 * 1024)   // backpressure: slow consumers are disconnected
                .setSendTimeLimit(10_000)
                .setTimeToFirstMessage(15_000)              // must CONNECT within 15s of the upgrade
                // H-02: Spring's STOMP broker can send frames to a session but has no built-in way to force-
                // close one from server code. This decorator keeps the raw WebSocketSession reachable by its
                // id (the same id SimpMessageHeaderAccessor uses) so RealtimeRouter can actually drop the
                // transport when a session is revoked, not just stop routing new frames to it.
                .addDecoratorFactory((WebSocketHandlerDecoratorFactory) handler -> new WebSocketHandlerDecorator(handler) {
                    @Override
                    public void afterConnectionEstablished(WebSocketSession session) throws Exception {
                        sessionRegistry.register(session);
                        super.afterConnectionEstablished(session);
                    }

                    @Override
                    public void afterConnectionClosed(WebSocketSession session, CloseStatus closeStatus) throws Exception {
                        sessionRegistry.unregister(session.getId());
                        super.afterConnectionClosed(session, closeStatus);
                    }
                });
    }
}
