package com.evolvex.exiwave.calls

import android.app.Activity
import android.os.Build
import android.view.WindowInsets

/**
 * TC-297: where the keyboard's top edge is, from the window's IME insets, in dp in window coordinates (the same
 * coordinates React Native's measureInWindow uses).
 *
 * The app runs edge-to-edge (React Native 0.86 / Android 15+), where the window no longer shrinks for the keyboard,
 * so a screen with a message box must pad itself by exactly what the keyboard covers. React Native's keyboard events
 * report the keyboard differently across phones and versions (sometimes the bottom of the screen as its top,
 * sometimes a height with or without the navigation bar), which left the message box behind the keyboard on some
 * phones. The window insets are what Android itself lays out edge-to-edge apps with, so they are the reliable source.
 *
 * Returns the keyboard's top edge (the window's height when the keyboard is hidden — nothing covered), or -1 when it
 * can't be read (Android 10 and older, no activity, not laid out yet) so the caller falls back to keyboard events.
 */
object ImeInsets {
    fun topDp(activity: Activity?): Double {
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return -1.0
        // A read of the insets Android last dispatched to the window (called from the JS thread; never throws into it).
        return try {
            val decor = activity.window?.decorView ?: return -1.0
            val insets = decor.rootWindowInsets ?: return -1.0
            val height = decor.height
            val density = activity.resources.displayMetrics.density
            if (height <= 0 || density <= 0f) return -1.0
            val ime = if (insets.isVisible(WindowInsets.Type.ime())) insets.getInsets(WindowInsets.Type.ime()).bottom else 0
            (height - ime).coerceAtLeast(0) / density.toDouble()
        } catch (_: Throwable) { -1.0 }
    }

    /**
     * TC-348: the same for the window a given view is in. A React Native Modal (the status composer) is its own
     * dialog window — the one the keyboard types into — so the activity's insets (topDp) say nothing about it, and
     * its keyboard went unmeasured: the text being typed slid behind the keyboard. Main thread only.
     */
    fun topDpForView(view: android.view.View?): Double {
        if (view == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return -1.0
        return try {
            val root = view.rootView ?: return -1.0
            val insets = root.rootWindowInsets ?: return -1.0
            val height = root.height
            val density = view.resources.displayMetrics.density
            if (height <= 0 || density <= 0f) return -1.0
            val ime = if (insets.isVisible(WindowInsets.Type.ime())) insets.getInsets(WindowInsets.Type.ime()).bottom else 0
            (height - ime).coerceAtLeast(0) / density.toDouble()
        } catch (_: Throwable) { -1.0 }
    }
}
