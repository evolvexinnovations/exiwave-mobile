package com.exiwave.identity;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.crypto.Hashing;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Peppered BCrypt. The password is first HMAC'd with the server-side pepper
 * (EXIWAVE_HASH_PEPPER, never stored), then bcrypt-hashed. A database leak alone therefore
 * cannot be used to verify password guesses offline without also stealing the pepper.
 */
@Component
public class PasswordHasher {
    private final BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder(12);
    private final ExiWaveProperties props;

    public PasswordHasher(ExiWaveProperties props) {
        this.props = props;
    }

    public String hash(String raw) {
        return bcrypt.encode(pepper(raw));
    }

    public boolean matches(String raw, String storedHash) {
        if (storedHash == null || storedHash.isBlank()) return false;
        return bcrypt.matches(pepper(raw), storedHash);
    }

    private String pepper(String raw) {
        return Hashing.hmacSha256Hex(props.security().hashPepper(), raw);
    }
}
