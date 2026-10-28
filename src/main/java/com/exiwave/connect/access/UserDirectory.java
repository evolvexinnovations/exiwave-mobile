package com.exiwave.connect.access;

import com.exiwave.connect.web.ConnectDtos.UserRef;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import org.springframework.stereotype.Component;

import java.util.*;

/** Read-only display info for Connect screens (name + masked phone). Never exposes full numbers. */
@Component
public class UserDirectory {
    private final UserRepository users;

    public UserDirectory(UserRepository users) {
        this.users = users;
    }

    public Map<UUID, UserRef> refs(Collection<UUID> ids) {
        Set<UUID> clean = new HashSet<>(ids);
        clean.remove(null);
        Map<UUID, UserRef> out = new HashMap<>();
        if (clean.isEmpty()) return out;
        for (User u : users.findAllById(clean)) out.put(u.getId(), ref(u));
        return out;
    }

    public UserRef ref(UUID id) {
        return id == null ? null : users.findById(id).map(UserDirectory::ref).orElse(new UserRef(id, "Unknown user", null));
    }

    public static UserRef ref(User u) {
        String name = u.getDisplayName() == null || u.getDisplayName().isBlank()
                ? (u.getFirstName() != null ? (u.getFirstName() + " " + Objects.toString(u.getLastName(), "")).trim() : "ExiWave user")
                : u.getDisplayName();
        return new UserRef(u.getId(), name, hint(u.getPhoneE164()));
    }

    public static String hint(String e164) {
        if (e164 == null || e164.length() < 4) return null;
        return "••••" + e164.substring(e164.length() - 4);
    }
}
