package com.exiwave.groups;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * 5 Dec (owner): what a group edit actually changed, one entry per change, for the members' chat lines:
 * {name: new name} · {description: "1"} · {onlyAdminsPost: "true"/"false"} · {onlyAdminsInvite: "true"/"false"}.
 * Unchanged values (the same name typed again) are not reported.
 */
final class GroupChanges {
    private GroupChanges() {}

    static List<Map<String, String>> of(GroupChat g, String name, String description, Boolean onlyAdminsPost, Boolean onlyAdminsInvite) {
        List<Map<String, String>> out = new ArrayList<>();
        if (name != null && !name.isBlank() && !name.equals(g.getName())) out.add(Map.of("name", name.length() > 100 ? name.substring(0, 100) : name));
        if (description != null && !Objects.equals(description, g.getDescription())) out.add(Map.of("description", description.isBlank() ? "0" : "1"));
        if (onlyAdminsPost != null && onlyAdminsPost != g.isOnlyAdminsPost()) out.add(Map.of("onlyAdminsPost", onlyAdminsPost.toString()));
        if (onlyAdminsInvite != null && onlyAdminsInvite != g.isOnlyAdminsInvite()) out.add(Map.of("onlyAdminsInvite", onlyAdminsInvite.toString()));
        return out;
    }
}
