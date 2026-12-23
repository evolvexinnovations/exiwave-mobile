package com.exiwave.common.security;

import com.exiwave.common.api.ApiError;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.idempotency.IdempotencyFilter;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import com.exiwave.common.web.CorrelationIdFilter;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.io.IOException;
import java.util.List;

/**
 * Stateless API security. No HTTP session, no CSRF (bearer tokens only, no cookies), CORS limited
 * to the configured origins, JSON error envelopes for 401/403, secure headers on.
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http, JwtAuthenticationFilter jwtFilter,
                                           InternalApiFilter internalFilter, IdempotencyFilter idempotencyFilter,
                                           ObjectMapper mapper, ExiWaveProperties props) throws Exception {
        http
            .csrf(csrf -> csrf.disable())
            .cors(cors -> cors.configurationSource(corsSource(props)))
            .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .headers(h -> h
                .contentTypeOptions(c -> {})
                .frameOptions(f -> f.deny())
                .referrerPolicy(r -> r.policy(org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER))
                .httpStrictTransportSecurity(hsts -> hsts.includeSubDomains(true).maxAgeInSeconds(31536000)))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/actuator/health/**", "/actuator/health", "/actuator/info").permitAll()
                .requestMatchers("/actuator/prometheus", "/actuator/metrics/**").hasRole("INTERNAL")
                .requestMatchers("/api-docs/**", "/swagger-ui/**", "/swagger-ui.html").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/v1/auth/register", "/api/v1/auth/password/login",
                        "/api/v1/auth/otp/request", "/api/v1/auth/otp/verify", "/api/v1/auth/firebase/verify",
                        "/api/v1/auth/refresh", "/api/v1/auth/logout", "/api/v1/auth/two-step/verify", "/api/v1/auth/two-step/forgot",
                        // 22 Dec: Forgot PIN on a new phone, by recovery email (signed out; bound to the two-step challenge).
                        "/api/v1/auth/two-step/forgot/email", "/api/v1/auth/two-step/forgot/email/verify",
                        "/api/v1/auth/passkeys/login/options", "/api/v1/auth/passkeys/login").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/v1/link/start", "/api/v1/link/claim").permitAll()
                .requestMatchers("/api/v1/public/**").permitAll()
                .requestMatchers("/ws/**").permitAll()   // authenticated at STOMP CONNECT (see realtime)
                .requestMatchers("/internal/**").hasRole("INTERNAL")
                .requestMatchers("/api/**").hasRole("USER")
                .anyRequest().denyAll())
            .exceptionHandling(e -> e
                .authenticationEntryPoint((req, res, ex) -> writeError(req, res, mapper, unauthenticatedCode(req)))
                .accessDeniedHandler((req, res, ex) -> writeError(req, res, mapper, ErrorCode.FORBIDDEN)))
            .addFilterBefore(internalFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterAfter(idempotencyFilter, AuthorizationFilter.class);
        return http.build();
    }

    // These filters live inside the security chain only; stop Boot from registering them a second time.
    @Bean public FilterRegistrationBean<JwtAuthenticationFilter> jwtReg(JwtAuthenticationFilter f) { return disabled(f); }
    @Bean public FilterRegistrationBean<InternalApiFilter> internalReg(InternalApiFilter f) { return disabled(f); }
    @Bean public FilterRegistrationBean<IdempotencyFilter> idemReg(IdempotencyFilter f) { return disabled(f); }

    private static <T extends jakarta.servlet.Filter> FilterRegistrationBean<T> disabled(T f) {
        FilterRegistrationBean<T> r = new FilterRegistrationBean<>(f);
        r.setEnabled(false);
        return r;
    }

    private static ErrorCode unauthenticatedCode(HttpServletRequest req) {
        return Boolean.TRUE.equals(req.getAttribute(JwtAuthenticationFilter.REVOKED_ATTRIBUTE))
                ? ErrorCode.SESSION_REVOKED : ErrorCode.UNAUTHENTICATED;
    }

    private static void writeError(HttpServletRequest req, HttpServletResponse res, ObjectMapper mapper, ErrorCode code)
            throws IOException {
        res.setStatus(code.status().value());
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        Object ref = req.getAttribute(CorrelationIdFilter.ATTRIBUTE);
        String message = switch (code) {
            case SESSION_REVOKED -> "Your session is no longer valid. Please sign in again.";
            case FORBIDDEN -> "You are not allowed to do that.";
            default -> "Authentication is required.";
        };
        mapper.writeValue(res.getOutputStream(), ApiError.of(code.name(), message, ref == null ? null : ref.toString()));
    }

    private static CorsConfigurationSource corsSource(ExiWaveProperties props) {
        CorsConfiguration cfg = new CorsConfiguration();
        // Always permit local dev and any exiwave.org origin, regardless of env config.
        java.util.List<String> patterns = new java.util.ArrayList<>(props.security().allowedOrigins());
        patterns.add("http://localhost:*");
        patterns.add("https://*.exiwave.org");
        patterns.add("https://exiwave.org");
        cfg.setAllowedOriginPatterns(patterns);
        cfg.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        cfg.setAllowedHeaders(List.of("Authorization", "Content-Type", "X-Client", "X-Refresh-Token",
                "X-Request-Id", "Idempotency-Key", "X-Device-Id",
                // 6 Dec: sends carry "X-Device-Check: 1" (5 Dec stale-devices check). Without it here the browser's
                // preflight refused every ExiWave Web send ("Not sent") — found on the live site.
                "X-Device-Check"));
        cfg.setExposedHeaders(List.of("X-Request-Id"));
        cfg.setAllowCredentials(false);
        cfg.setMaxAge(3600L);
        UrlBasedCorsConfigurationSource src = new UrlBasedCorsConfigurationSource();
        src.registerCorsConfiguration("/**", cfg);
        return src;
    }
}
