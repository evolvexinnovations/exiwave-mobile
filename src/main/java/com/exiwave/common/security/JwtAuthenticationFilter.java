package com.exiwave.common.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Optional;

/**
 * Bearer token authentication. A syntactically valid token is still rejected when its session,
 * device or account has been revoked ({@link TokenRevocationCheck}); the token is never logged.
 */
@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {
    private final JwtService jwt;
    private final TokenRevocationCheck revocation;

    public JwtAuthenticationFilter(JwtService jwt, TokenRevocationCheck revocation) {
        this.jwt = jwt;
        this.revocation = revocation;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String header = req.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ") && header.length() > 7) {
            Optional<AuthenticatedUser> parsed = jwt.parse(header.substring(7).trim());
            if (parsed.isPresent()) {
                AuthenticatedUser user = parsed.get();
                if (revocation.isActive(user.userId(), user.sessionId(), user.deviceId())) {
                    var auth = new UsernamePasswordAuthenticationToken(user, null,
                            List.of(new SimpleGrantedAuthority("ROLE_USER")));
                    auth.setDetails(new WebAuthenticationDetailsSource().buildDetails(req));
                    SecurityContextHolder.getContext().setAuthentication(auth);
                    MDC.put("userId", user.userId().toString());
                } else {
                    req.setAttribute(REVOKED_ATTRIBUTE, Boolean.TRUE);
                }
            }
        }
        chain.doFilter(req, res);
    }

    public static final String REVOKED_ATTRIBUTE = "exiwave.tokenRevoked";
}
