package com.exiwave.common.security;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.crypto.Hashing;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

/**
 * Operations endpoints under /internal/** require a separate shared secret in
 * {@code X-Internal-Token}. They are additionally expected to be unreachable from the public
 * ALB listener (see infra). Without a configured token, every internal request is denied.
 */
@Component
public class InternalApiFilter extends OncePerRequestFilter {
    private final String token;

    public InternalApiFilter(ExiWaveProperties props) {
        this.token = props.security().internalApiToken();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/internal/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String presented = req.getHeader("X-Internal-Token");
        if (token != null && !token.isBlank() && presented != null && Hashing.constantTimeEquals(token, presented)) {
            var auth = new UsernamePasswordAuthenticationToken("internal", null,
                    List.of(new SimpleGrantedAuthority("ROLE_INTERNAL")));
            SecurityContextHolder.getContext().setAuthentication(auth);
        }
        chain.doFilter(req, res);
    }
}
