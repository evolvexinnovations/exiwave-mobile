package com.exiwave.games.engine;

import com.exiwave.common.error.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

/** Jackson helpers shared by the engines (challenge and room). */
public final class Json {
    public static final ObjectMapper MAPPER = new ObjectMapper();
    private Json() {}

    public static ObjectNode read(String json) {
        try {
            JsonNode n = MAPPER.readTree(json == null || json.isBlank() ? "{}" : json);
            if (!n.isObject()) throw ApiException.badRequest("Move must be a JSON object.");
            return (ObjectNode) n;
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            throw ApiException.badRequest("Malformed JSON.");
        }
    }

    public static String write(JsonNode n) {
        try { return MAPPER.writeValueAsString(n); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }

    public static int requireInt(ObjectNode o, String field, int min, int max) {
        JsonNode v = o.get(field);
        if (v == null || !v.canConvertToInt()) throw ApiException.badRequest("Missing '" + field + "'.");
        int i = v.asInt();
        if (i < min || i > max) throw ApiException.badRequest("'" + field + "' out of range.");
        return i;
    }
}
