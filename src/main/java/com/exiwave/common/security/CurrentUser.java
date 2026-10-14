package com.exiwave.common.security;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/** Access to the authenticated principal from services that need it (controllers pass it explicitly). */
public final class CurrentUser {
    private CurrentUser() {}

    public static AuthenticatedUser require() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a != null && a.getPrincipal() instanceof AuthenticatedUser u) return u;
        throw new ApiException(ErrorCode.UNAUTHENTICATED, "Authentication is required.");
    }
}
