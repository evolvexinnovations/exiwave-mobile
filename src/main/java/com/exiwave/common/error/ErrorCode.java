package com.exiwave.common.error;

import org.springframework.http.HttpStatus;

/**
 * Closed error vocabulary shared with the client (mirrors the mobile app's errorCodes.ts).
 * Adding a code is a contract decision; unknown codes degrade to the HTTP status on the client.
 */
public enum ErrorCode {
    UNAUTHENTICATED(HttpStatus.UNAUTHORIZED),
    SESSION_EXPIRED(HttpStatus.UNAUTHORIZED),
    INVALID_TOKEN(HttpStatus.UNAUTHORIZED),
    SESSION_REVOKED(HttpStatus.UNAUTHORIZED),
    ACCOUNT_TERMINATED(HttpStatus.UNAUTHORIZED),
    ACCOUNT_SUSPENDED(HttpStatus.FORBIDDEN),

    FORBIDDEN(HttpStatus.FORBIDDEN),
    PERMISSION_DENIED(HttpStatus.FORBIDDEN),
    COMMUNICATION_NOT_ALLOWED(HttpStatus.FORBIDDEN),
    CONFIRMATION_REQUIRED(HttpStatus.FORBIDDEN),
    COUNTRY_NOT_AVAILABLE(HttpStatus.FORBIDDEN),
    FEATURE_DISABLED(HttpStatus.FORBIDDEN),

    NOT_FOUND(HttpStatus.NOT_FOUND),
    RESOURCE_NOT_FOUND(HttpStatus.NOT_FOUND),

    BAD_REQUEST(HttpStatus.BAD_REQUEST),
    VALIDATION_FAILED(HttpStatus.BAD_REQUEST),
    PAYLOAD_TOO_LARGE(HttpStatus.PAYLOAD_TOO_LARGE),
    UNSUPPORTED_MEDIA_TYPE(HttpStatus.UNSUPPORTED_MEDIA_TYPE),
    BUSINESS_RULE_VIOLATION(HttpStatus.UNPROCESSABLE_ENTITY),

    GONE(HttpStatus.GONE),

    CONFLICT(HttpStatus.CONFLICT),
    DUPLICATE_RESOURCE(HttpStatus.CONFLICT),
    INVALID_STATE(HttpStatus.CONFLICT),
    /** 5 Dec: an end-to-end send missed a device that has keys; the client refreshes keys and retries. */
    STALE_DEVICES(HttpStatus.CONFLICT),

    RATE_LIMITED(HttpStatus.TOO_MANY_REQUESTS),
    TOO_MANY_ATTEMPTS(HttpStatus.TOO_MANY_REQUESTS),
    QUOTA_EXCEEDED(HttpStatus.TOO_MANY_REQUESTS),

    DEPENDENCY_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE),
    INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR);

    private final HttpStatus status;

    ErrorCode(HttpStatus status) {
        this.status = status;
    }

    public HttpStatus status() {
        return status;
    }
}
