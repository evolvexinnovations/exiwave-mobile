package com.exiwave.connect.support;

import com.exiwave.common.error.ApiException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;

import java.util.LinkedHashMap;
import java.util.Map;

/** JSON helpers for the TEXT document columns (bounded, never throws raw parser errors at clients). */
public final class Json {
    public static final ObjectMapper MAPPER = new ObjectMapper().registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

    private Json() {}

    public static String write(Object o) {
        try {
            return MAPPER.writeValueAsString(o);
        } catch (Exception e) {
            throw new IllegalStateException("json write failed", e);
        }
    }

    public static String write(Object o, int maxChars, String what) {
        String s = write(o);
        if (s.length() > maxChars) throw ApiException.badRequest(what + " is too large (max " + (maxChars / 1024) + " KB).");
        return s;
    }

    public static Map<String, Object> map(String s) {
        if (s == null || s.isBlank()) return new LinkedHashMap<>();
        try {
            Map<String, Object> m = MAPPER.readValue(s, MAP);
            return m == null ? new LinkedHashMap<>() : m;
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }

    /** Parses any JSON value; returns the raw string if it is not JSON. */
    public static Object any(String s) {
        if (s == null) return null;
        try {
            return MAPPER.readValue(s, Object.class);
        } catch (Exception e) {
            return s;
        }
    }

    public static <T> T read(String s, Class<T> type) {
        try {
            return MAPPER.readValue(s, type);
        } catch (Exception e) {
            throw new IllegalStateException("json read failed", e);
        }
    }
}
