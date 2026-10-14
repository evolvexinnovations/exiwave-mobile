# ADR-0002: Phone number + OTP identity; no password
Status: accepted (product decision 2026-10-14). The server stores HMAC-SHA256(pepper, "sha256:" + SHA-256(E.164)) only (the same derivation discovery uses); the raw
number is used transiently to send the code. Contact discovery matches device-computed SHA-256 digests
re-keyed with the pepper. Limitation: the number space is small, so discovery is rate-limited and
submitted digests are never persisted. Recovery = re-verifying the number; there is no secondary factor yet.
