package com.exiwave.common.api;

import java.util.Map;

/**
 * The error envelope. {@code errorCode} is the stable vocabulary the client switches on;
 * {@code message} is user-safe; {@code reference} correlates with server logs. {@code details}
 * is only present for validation errors (field -> problem).
 */
public record ApiError(boolean success, String errorCode, String message, String reference, Map<String, String> details) {
    public static ApiError of(String errorCode, String message, String reference) {
        return new ApiError(false, errorCode, message, reference, null);
    }
}
