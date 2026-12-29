package com.exiwave.realtime;

import jakarta.servlet.ServletContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.server.standard.ServletServerContainerFactoryBean;

/**
 * 28 Dec 2026 (owner: messages and notifications not arriving properly; 27 Dec live check).
 * Tomcat's WebSocket text-frame buffer defaults to 8 KB, below the 128 KB STOMP limit set in
 * {@link WebSocketConfig#configureWebSocketTransport}. A client frame between the two - e.g. a batch
 * of a few hundred message acks - made the container close the socket with 1009 ("message too big")
 * before STOMP ever saw it, so the client missed realtime messages, receipts and calls until it
 * reconnected. Clients now send small ack frames too; this keeps older app versions connected.
 */
@Configuration
public class WebSocketContainerConfig {

    /** Same as the STOMP message size limit in WebSocketConfig. */
    public static final int MAX_FRAME_BYTES = 128 * 1024;

    @Bean
    public ServletServerContainerFactoryBean createWebSocketContainer() {
        ServletServerContainerFactoryBean container = new OnlyWithAServer();
        container.setMaxTextMessageBufferSize(MAX_FRAME_BYTES);
        container.setMaxBinaryMessageBufferSize(MAX_FRAME_BYTES);
        return container;
    }

    /**
     * Applies the sizes only when a real WebSocket server exists. Tests that run without one (MockMvc) have
     * no server container in the ServletContext, where the plain factory bean refuses to start.
     */
    static final class OnlyWithAServer extends ServletServerContainerFactoryBean {
        private ServletContext context;

        @Override
        public void setServletContext(ServletContext servletContext) {
            this.context = servletContext;
            super.setServletContext(servletContext);
        }

        @Override
        public void afterPropertiesSet() {
            if (context == null || context.getAttribute("jakarta.websocket.server.ServerContainer") == null) return;
            super.afterPropertiesSet();
        }
    }
}
