package com.exiwave.common.idempotency;

import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.security.AuthenticatedUser;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingResponseWrapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.Optional;

/**
 * Generic replay protection for state-changing JSON calls: a client that retries a POST/PUT/PATCH with
 * the same {@code Idempotency-Key} gets the stored response instead of a second execution. Keys are
 * scoped to the authenticated user and kept for 24 hours. Domain-level idempotency (clientMessageId,
 * clientItemId, refresh-token rotation) exists independently; this is defence in depth for the rest.
 */
@Component
public class IdempotencyFilter extends OncePerRequestFilter {
    public static final String HEADER = "Idempotency-Key";
    private static final Duration TTL = Duration.ofHours(24);
    private static final int MAX_BODY = 64 * 1024;

    private final IdempotencyRecordRepository records;
    private final TransactionTemplate tx;
    private final Clock clock;

    public IdempotencyFilter(IdempotencyRecordRepository records, TransactionTemplate tx, Clock clock) {
        this.records = records;
        this.tx = tx;
        this.clock = clock;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest req) {
        String m = req.getMethod();
        String key = req.getHeader(HEADER);
        return key == null || key.isBlank() || key.length() > 128 || !(m.equals("POST") || m.equals("PUT") || m.equals("PATCH"))
                || !req.getRequestURI().startsWith("/api/") || req.getRequestURI().contains("/transfers/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a == null || !(a.getPrincipal() instanceof AuthenticatedUser user)) {
            chain.doFilter(req, res);
            return;
        }
        String keyHash = Hashing.sha256Hex(user.userId() + ":" + req.getMethod() + ":" + req.getRequestURI() + ":" + req.getHeader(HEADER));
        Optional<IdempotencyRecord> existing = records.findById(keyHash).filter(r -> r.getExpiresAt().isAfter(clock.instant()));
        if (existing.isPresent()) {
            res.setStatus(existing.get().getResponseStatus());
            res.setContentType(MediaType.APPLICATION_JSON_VALUE);
            res.setHeader("Idempotent-Replayed", "true");
            res.getWriter().write(existing.get().getResponseBody());
            return;
        }
        ContentCachingResponseWrapper wrapper = new ContentCachingResponseWrapper(res);
        try {
            chain.doFilter(req, wrapper);
        } finally {
            int status = wrapper.getStatus();
            byte[] body = wrapper.getContentAsByteArray();
            if (status < 500 && body.length <= MAX_BODY && isJson(wrapper.getContentType())) {
                String text = new String(body, StandardCharsets.UTF_8);
                try {
                    tx.executeWithoutResult(s -> records.save(new IdempotencyRecord(keyHash, user.userId(), status, text, clock.instant(), clock.instant().plus(TTL))));
                } catch (DataIntegrityViolationException ignored) {
                    // concurrent duplicate: the other request stored it first
                }
            }
            wrapper.copyBodyToResponse();
        }
    }

    private static boolean isJson(String contentType) {
        return contentType != null && contentType.contains("json");
    }
}
