package com.exiwave.common.api;

/**
 * The success envelope every endpoint returns: {@code { success, message, data }}.
 * The ExiWave mobile client unwraps {@code data} (see its axiosInstance.unwrap).
 */
public record ApiResponse<T>(boolean success, String message, T data) {
    public static <T> ApiResponse<T> ok(T data) {
        return new ApiResponse<>(true, "OK", data);
    }
    public static <T> ApiResponse<T> ok(String message, T data) {
        return new ApiResponse<>(true, message, data);
    }
    public static ApiResponse<Void> ok() {
        return new ApiResponse<>(true, "OK", null);
    }
}
