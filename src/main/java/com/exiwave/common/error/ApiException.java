package com.exiwave.common.error;

import java.util.Map;

/** The one exception type services throw for expected failures. Message must be user-safe. */
public class ApiException extends RuntimeException {
    private final ErrorCode code;
    private final Map<String, String> details;

    public ApiException(ErrorCode code, String message) {
        this(code, message, null);
    }

    public ApiException(ErrorCode code, String message, Map<String, String> details) {
        super(message);
        this.code = code;
        this.details = details;
    }

    public ErrorCode code() {
        return code;
    }

    public Map<String, String> details() {
        return details;
    }

    /** True for a "not found" (RESOURCE_NOT_FOUND or NOT_FOUND) error. */
    public static boolean isNotFound(ApiException e) {
        return e.code() == ErrorCode.RESOURCE_NOT_FOUND || e.code() == ErrorCode.NOT_FOUND;
    }

    public static ApiException notFound(String what) {
        return new ApiException(ErrorCode.RESOURCE_NOT_FOUND, what + " was not found.");
    }

    public static ApiException forbidden(String message) {
        return new ApiException(ErrorCode.PERMISSION_DENIED, message);
    }

    public static ApiException badRequest(String message) {
        return new ApiException(ErrorCode.BAD_REQUEST, message);
    }

    public static ApiException conflict(String message) {
        return new ApiException(ErrorCode.CONFLICT, message);
    }

    public static ApiException invalidState(String message) {
        return new ApiException(ErrorCode.INVALID_STATE, message);
    }

    public static ApiException rateLimited() {
        return new ApiException(ErrorCode.RATE_LIMITED, "Too many requests. Please wait and try again.");
    }
}
