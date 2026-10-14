package com.exiwave.assistant;

import java.util.Map;

/** Closed set of things @exi may do. Anything else is UNSUPPORTED — never improvised. */
public record Intent(Type type, Map<String, String> slots, double confidence) {
    public enum Type { CALL_CONTACT, ADD_SHOPPING_ITEM, CREATE_REMINDER, SEARCH_YOUTUBE, SEARCH_SPOTIFY, REMEMBER, UNSUPPORTED }

    public String slot(String key) {
        return slots == null ? null : slots.get(key);
    }

    public static Intent unsupported() {
        return new Intent(Type.UNSUPPORTED, Map.of(), 0);
    }
}
