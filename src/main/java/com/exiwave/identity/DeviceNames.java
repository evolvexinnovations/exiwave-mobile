package com.exiwave.identity;

/**
 * A readable name for a linked web device from its browser's User-Agent, e.g. "Chrome on Windows". Pure and
 * deliberately coarse (no versions): it is only a label in the user's linked-devices list.
 */
public final class DeviceNames {
    static final int MAX = 80;

    private DeviceNames() {}

    /** "{browser} on {os}", just "{browser}" when the OS is unknown, or null when nothing is recognisable. */
    public static String fromUserAgent(String ua) {
        if (ua == null || ua.isBlank()) return null;
        String browser = browser(ua), os = os(ua);
        String name = os != null ? browser + " on " + os : "Browser".equals(browser) ? null : browser;
        return name == null || name.length() <= MAX ? name : name.substring(0, MAX);
    }

    /** Order matters: Edge/Opera/Samsung UAs also say Chrome, and Chrome UAs also say Safari. */
    static String browser(String ua) {
        if (ua.contains("Edg")) return "Edge";
        if (ua.contains("OPR") || ua.contains("Opera")) return "Opera";
        if (ua.contains("SamsungBrowser")) return "Samsung Internet";
        if (ua.contains("Firefox") || ua.contains("FxiOS")) return "Firefox";
        if (ua.contains("Chrome") || ua.contains("CriOS")) return "Chrome";
        if (ua.contains("Safari")) return "Safari";
        return "Browser";
    }

    /** Order matters: iPhone UAs say "like Mac OS X", Android UAs say Linux. */
    static String os(String ua) {
        if (ua.contains("iPad")) return "iPad";
        if (ua.contains("iPhone") || ua.contains("iPod")) return "iPhone";
        if (ua.contains("Android")) return "Android";
        if (ua.contains("CrOS")) return "ChromeOS";
        if (ua.contains("Windows")) return "Windows";
        if (ua.contains("Mac OS X")) return "Mac";
        if (ua.contains("Linux")) return "Linux";
        return null;
    }
}
