package com.exiwave.trace;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.identity.dto.AuthDtos.AuthResponse;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;

import java.time.Clock;

/**
 * Notes every successful sign-in (3 Dec 2026): OTP, Firebase, password, two-step, passkey, linked web/desktop
 * sessions — anything that answers with a fresh session. Token refreshes are not sign-ins and are skipped.
 * Recording never blocks or fails a sign-in.
 */
@RestControllerAdvice
public class LoginEventRecorder implements ResponseBodyAdvice<Object> {
    private static final Logger log = LoggerFactory.getLogger(LoginEventRecorder.class);
    private final TraceStore store;
    private final Clock clock;

    public LoginEventRecorder(TraceStore store, Clock clock) { this.store = store; this.clock = clock; }

    @Override
    public boolean supports(MethodParameter returnType, Class<? extends HttpMessageConverter<?>> converterType) {
        return ApiResponse.class.isAssignableFrom(returnType.getParameterType());
    }

    @Override
    public Object beforeBodyWrite(Object body, MethodParameter returnType, MediaType contentType, Class<? extends HttpMessageConverter<?>> converter,
                                  ServerHttpRequest request, ServerHttpResponse response) {
        if (body instanceof ApiResponse<?> r && r.data() instanceof AuthResponse a && a.token() != null && a.userId() != null
                && request instanceof ServletServerHttpRequest sr) {
            HttpServletRequest http = sr.getServletRequest();
            String method = methodOf(http.getRequestURI());
            if (method != null) {
                try {
                    store.recordLogin(a.userId(), a.deviceId(), a.sessionId(), method, cut(http.getRemoteAddr(), 64),
                            cut(header(http, "CloudFront-Viewer-City"), 80), cut(header(http, "CloudFront-Viewer-Country-Region-Name", "CloudFront-Viewer-Country-Region"), 80),
                            cut(header(http, "CloudFront-Viewer-Country"), 8), cut(header(http, "User-Agent"), 200), clock.instant());
                } catch (RuntimeException e) {
                    log.warn("login event not recorded: {}", e.getClass().getSimpleName());
                }
            }
        }
        return body;
    }

    /** Which sign-in this was, from the path; null = not a sign-in (e.g. token refresh). Package-private for tests. */
    static String methodOf(String uri) {
        if (uri == null || uri.endsWith("/refresh")) return null;
        if (uri.contains("/otp/verify")) return "OTP";
        if (uri.contains("/firebase/verify")) return "FIREBASE";
        if (uri.contains("/password/login")) return "PASSWORD";
        if (uri.contains("/two-step/verify")) return "TWO_STEP";
        if (uri.endsWith("/auth/register")) return "REGISTER";
        if (uri.contains("passkey")) return "PASSKEY";
        if (uri.contains("link")) return "LINKED";
        return "OTHER";
    }

    private static String header(HttpServletRequest h, String... names) {
        for (String n : names) { String v = h.getHeader(n); if (v != null && !v.isBlank()) return v.trim(); }
        return null;
    }

    static String cut(String s, int max) {
        if (s == null) return null;
        String c = s.replaceAll("\\p{Cntrl}", "").trim();
        return c.isEmpty() ? null : c.length() > max ? c.substring(0, max) : c;
    }
}
