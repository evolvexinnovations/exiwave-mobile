package com.exiwave.common.error;

import com.exiwave.common.api.ApiError;
import com.exiwave.common.web.CorrelationIdFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Every failure becomes the error envelope. Nothing from an internal exception (SQL, stack
 * traces, class names) reaches the client; the {@code reference} ties the response to the log line.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ApiError> api(ApiException ex, HttpServletRequest req) {
        ErrorCode code = ex.code();
        if (code.status().is5xxServerError()) {
            log.error("api-error code={} ref={} path={}", code, ref(req), req.getRequestURI(), ex);
        } else if (log.isDebugEnabled()) {
            log.debug("api-error code={} ref={} path={} msg={}", code, ref(req), req.getRequestURI(), ex.getMessage());
        }
        return ResponseEntity.status(code.status())
                .body(new ApiError(false, code.name(), ex.getMessage(), ref(req), ex.details()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> validation(MethodArgumentNotValidException ex, HttpServletRequest req) {
        Map<String, String> details = new LinkedHashMap<>();
        ex.getBindingResult().getFieldErrors().forEach(fe -> details.putIfAbsent(fe.getField(), fe.getDefaultMessage()));
        ex.getBindingResult().getGlobalErrors().forEach(ge -> details.putIfAbsent(ge.getObjectName(), ge.getDefaultMessage()));
        return ResponseEntity.badRequest()
                .body(new ApiError(false, ErrorCode.VALIDATION_FAILED.name(), "Some fields are invalid.", ref(req), details));
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ApiError> constraint(ConstraintViolationException ex, HttpServletRequest req) {
        Map<String, String> details = new LinkedHashMap<>();
        ex.getConstraintViolations().forEach(v -> details.putIfAbsent(v.getPropertyPath().toString(), v.getMessage()));
        return ResponseEntity.badRequest()
                .body(new ApiError(false, ErrorCode.VALIDATION_FAILED.name(), "Some fields are invalid.", ref(req), details));
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MissingServletRequestParameterException.class,
            MethodArgumentTypeMismatchException.class})
    public ResponseEntity<ApiError> badRequest(Exception ex, HttpServletRequest req) {
        return body(ErrorCode.BAD_REQUEST, "The request could not be read.", req);
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiError> method(HttpRequestMethodNotSupportedException ex, HttpServletRequest req) {
        return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED)
                .body(ApiError.of(ErrorCode.BAD_REQUEST.name(), "Method not allowed.", ref(req)));
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    public ResponseEntity<ApiError> mediaType(HttpMediaTypeNotSupportedException ex, HttpServletRequest req) {
        return body(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Unsupported content type.", req);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ApiError> tooLarge(MaxUploadSizeExceededException ex, HttpServletRequest req) {
        return body(ErrorCode.PAYLOAD_TOO_LARGE, "The upload exceeds the allowed size.", req);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiError> noResource(NoResourceFoundException ex, HttpServletRequest req) {
        return body(ErrorCode.NOT_FOUND, "Not found.", req);
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ApiError> authentication(AuthenticationException ex, HttpServletRequest req) {
        return body(ErrorCode.UNAUTHENTICATED, "Authentication is required.", req);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiError> accessDenied(AccessDeniedException ex, HttpServletRequest req) {
        return body(ErrorCode.FORBIDDEN, "You are not allowed to do that.", req);
    }

    @ExceptionHandler(OptimisticLockingFailureException.class)
    public ResponseEntity<ApiError> optimistic(OptimisticLockingFailureException ex, HttpServletRequest req) {
        return body(ErrorCode.CONFLICT, "This was changed by another request. Please retry.", req);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ApiError> integrity(DataIntegrityViolationException ex, HttpServletRequest req) {
        log.warn("integrity-violation ref={} path={}", ref(req), req.getRequestURI());
        return body(ErrorCode.CONFLICT, "This conflicts with existing data.", req);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> unexpected(Exception ex, HttpServletRequest req) {
        if (poolExhausted(ex)) {
            // Overload, not a bug: every DB connection stayed busy for the whole connection timeout. Answer 503 +
            // Retry-After so the apps retry in a moment (load test: 1,000 sign-ins at once → 1 % of them).
            log.warn("db-pool-busy ref={} path={}", ref(req), req.getRequestURI());
            return ResponseEntity.status(ErrorCode.DEPENDENCY_UNAVAILABLE.status()).header("Retry-After", "2")
                    .body(ApiError.of(ErrorCode.DEPENDENCY_UNAVAILABLE.name(), "ExiWave is very busy right now. Please try again in a moment.", ref(req)));
        }
        log.error("unhandled ref={} path={}", ref(req), req.getRequestURI(), ex);
        return body(ErrorCode.INTERNAL_ERROR, "Something went wrong. Please try again.", req);
    }

    /** True when the cause chain is "no free DB connection within the timeout" (HikariCP). */
    static boolean poolExhausted(Throwable ex) {
        for (Throwable t = ex; t != null; t = t.getCause() == t ? null : t.getCause())
            if (t instanceof java.sql.SQLTransientConnectionException) return true;
        return false;
    }

    private static ResponseEntity<ApiError> body(ErrorCode code, String message, HttpServletRequest req) {
        return ResponseEntity.status(code.status()).body(ApiError.of(code.name(), message, ref(req)));
    }

    private static String ref(HttpServletRequest req) {
        Object ref = req.getAttribute(CorrelationIdFilter.ATTRIBUTE);
        return ref == null ? null : ref.toString();
    }
}
