# ExiWave — Security Audit Report

**Date:** 6 December 2026
**Scope:** ExiWave backend (`exiwave`, commit `3fe2b66`), ExiWave Web + public website + Admin Console (`exiwave-web`, commit `243b027`), ExiWave mobile app (`exiwave-mobile`, working copy of 6 Dec), Terraform infrastructure (`exiwave/infra/terraform`), CI/CD workflows, git history of both git repositories.
**Method:** source review with traced execution paths, automated secret scan across every commit, dependency audit, a custom Semgrep rule set, and live reproduction of suspected issues against a local copy of the current backend (fresh database, test accounts only). **No production system, production data or AWS account was touched.**
**Status of this document:** Phase 3 (audit) — **no application code has been changed.** Remediation starts only after approval.

> Secret values are never shown in this report. Where a secret-like value was found, only its type and location are given.

---

## 1. Executive summary

ExiWave's security foundations are strong. Access tokens are verified correctly, admin access is enforced on the server for all 98 admin endpoints, every SQL query is parameterised, files are only downloadable by the people they were sent to, WebSocket subscriptions are locked to the caller's own queue, payments are signature-checked, and secrets live in AWS Secrets Manager. The git history contains **no live credentials**.

The audit found **no Critical issues**. It found **2 High**, **9 Medium** and **12 Low** issues. Both High findings were **reproduced on a local copy of the backend**:

| ID | Severity | Finding | Reproduced |
|---|---|---|---|
| H-01 | High | Every per-IP rate limit can be bypassed with a forged `X-Forwarded-For` header (SMS-pumping cost risk, sign-up/sign-in abuse) | **Yes** — 25/25 OTP requests accepted with a fake header vs. blocked after 20 without |
| H-02 | High | A logged-out / revoked session keeps receiving new messages over its already-open WebSocket | **Yes** — message frame delivered after logout while REST returned 401 |
| M-01 | Medium | Privacy Policy says calls are end-to-end encrypted, but call media is not (LiveKit Cloud, no E2EE) | Code + config |
| M-02 | Medium | Message sender identity is not bound to the sender's encryption key (a hostile server could forge "from") | Code |
| M-03 | Medium | No Double Ratchet: no forward secrecy if a device's long-term keys are stolen | Code (documented by the team) |
| M-04 | Medium | ExiWave Web keeps the refresh token and private E2E keys in `localStorage` | Code |
| M-05 | Medium | Encrypted chat backups use a weak password KDF (12,000 × SHA-512) | Code |
| M-06 | Medium | OTP "dev code" can be switched to work for **every** number on prod (`*`) with only a warning; an old fixed code + test numbers is in git history | Code + git history (currently **off** in live config — verified) |
| M-07 | Medium | Dependencies behind on security patches (Spring Boot 3.4.5 / Tomcat 10.1.40, react-router-dom, mobile transitive deps) | npm audit + version check |
| M-08 | Medium | No WAF / edge rate limiting on the API load balancer or CloudFront | Terraform |
| M-09 | Medium | Terraform plan files (full infrastructure state) committed to git | Git |

The two High issues and M-06 should be fixed before a wide public launch. M-01 is a wording-or-implementation decision for the owner. None of the findings require taking the service offline.

---

## 2. Architecture overview

| Layer | Technology | Where |
|---|---|---|
| API | Java 21, Spring Boot 3.4.5 modular monolith (identity, messaging, realtime, calls, groups, channels, status, transfer, backup, assistant/Exi, games, Connect business platform, SIP threat intelligence, app admin), JdbcTemplate + JPA, Flyway | ECS Fargate behind an AWS ALB (`api.exiwave.org`) |
| Data | PostgreSQL 16 (RDS, encrypted, private subnets, 14-day backups, deletion protection, AWS-managed master secret), Redis (sidecar in the task, localhost only) | `infra/terraform/main.tf` |
| Real time | STOMP over WebSocket `/ws`, per-device routing, cross-instance fan-out via Redis pub/sub | `realtime/` |
| Calls | LiveKit Cloud SFU; server mints per-room access tokens | `calls/` |
| Files | 25 MB relay (Postgres) + large uploads to a private S3 bucket via short-lived presigned URLs; content encrypted on the device | `transfer/` |
| Web | React/Vite SPA `web.exiwave.org` (S3 + CloudFront, strict CSP); public site + Admin/Connect Console `www.exiwave.org` (S3 + CloudFront) | `exiwave-web` |
| Mobile | Expo SDK 57 React Native (Android), E2E crypto on TweetNaCl, tokens in the Android Keystore via `expo-secure-store` | `exiwave-mobile` |
| E2E | X3DH-style key agreement (X25519) + XSalsa20-Poly1305 per recipient device; signed prekeys (Ed25519); per-message ephemeral key; security-code (safety number) screen | `mobile/src/core/crypto/e2ee.ts`, `web/src/crypto/e2ee.ts` |
| CI/CD | GitHub Actions → ECR/ECS via OIDC (no long-lived AWS keys); weekly security-scan workflow | `.github/workflows` |

---

## 3. Repository inspection summary

| Repository | Files reviewed | Notes |
|---|---|---|
| `exiwave` (backend + infra) | 506 Java source files, 90 Flyway migrations, `application*.yml`, 11 Terraform files, 3 workflows, Dockerfile, scripts | 93 commits, 5 branches scanned for secrets |
| `exiwave-web` | 250 TypeScript/React files (`src/`), public site (`site/`), `index.html`, `console.html`, Vite config, deploy scripts | 29 commits scanned for secrets |
| `exiwave-mobile` | `src/` (6.7 MB), plugins, scripts, e2e tests, `app.config.ts`, `google-services.json`, build scripts, lockfile | Not a git repository → no history to scan |

Tools and evidence:
- **Secret scan** — custom scanner (AWS keys, private keys, OpenAI/Anthropic/Google/GitHub/Slack/Razorpay/Stripe/Twilio patterns, JWTs, credentials in URLs, high-entropy secret assignments) over **every added line of every commit** plus the current mobile files. Tools downloaded from GitHub (gitleaks, osv-scanner) were not permitted in this environment; the custom scanner covered the same pattern families.
- **Dependency audit** — `npm audit` (web: production and all; mobile: production); backend versions resolved from the Maven build and checked against known advisories (an online CVE database was not reachable from this environment — see M-07).
- **SAST** — Semgrep with a custom rule set (SQL concatenation, weak randomness/hashing/cipher modes, command execution, TLS trust-all, secrets in logs, path building, unsafe deserialisation, `dangerouslySetInnerHTML`/`innerHTML`, `eval`, unsafe navigation, `postMessage('*')`). The public Semgrep registry was not reachable.
- **Live verification** — current backend built from commit `3fe2b66`, run locally on a fresh database with the `dev` profile; tests used throw-away accounts only.
- **Existing test suites** — backend unit tests (831) and integration tests run against the current code (results in §K below).

## 4. Files and directories inspected

All of: `exiwave/src/main/**`, `exiwave/src/main/resources/**`, `exiwave/infra/terraform/**`, `exiwave/.github/workflows/**`, `exiwave/Dockerfile`, `exiwave-web/src/**`, `exiwave-web/site/**`, `exiwave-web/{index,console}.html`, `exiwave-web/vite.config.ts`, `exiwave-web/scripts/**`, `exiwave-mobile/src/**`, `exiwave-mobile/plugins/**`, `exiwave-mobile/app.config.ts`, lockfiles of both JS projects, and full git history of both git repositories. Security-critical files were read line by line: `SecurityConfig`, `JwtService`, `JwtAuthenticationFilter`, `InternalApiFilter`, `AuthService`, `AuthController`, `FirebaseTokenVerifier`, `RateLimiter`, `CoreConfig`, `ConnectAccess`, `PlatformAdminBootstrap`, `StompAuthInterceptor`, `WebSocketConfig`, `RealtimeRouter`, `MessagingService` (send/sync/ack paths), `TransferService`/`TransferController`, `ChatBackupService`, `CallService` (LiveKit), `DeviceLinkService`, `OutboundHttp` (SSRF guard), `RazorpayGateway`/`PlanService`, `GlobalExceptionHandler`, all public controllers, mobile `e2ee.ts`, `messageStore.ts`, `backup/crypto.ts`, `auth/accounts.ts`, web `keystore.ts`, `api.ts`, `MessageBubble.tsx`, `formatting.ts`, and the Terraform for RDS, security groups, ALB, ECS, IAM, S3, CloudFront and OIDC.

## 5. Excluded and why

| Excluded | Reason |
|---|---|
| `node_modules/`, `target/`, `dist/`, `dist-console/`, `android/` build output, binary assets (images, sounds, fonts, APKs) | Generated or third-party; dependencies were assessed through lockfiles and `npm audit` instead |
| `IdeaProjects/exiwave-backend` | Stale copy containing a single initial commit; the deployed backend is `exiwave` |
| `IdeaProjects/exiwave-mobile-prod` | Empty git repository (no commits, no files) |
| `IdeaProjects/exiwave-stale-*` | Stale copy, not deployed |
| Live AWS account (IAM, CloudTrail, actual S3/RDS settings) | No read access from this session; the assessment is of the Terraform definitions, which may differ from manual console changes |
| Git history of `exiwave-mobile` | Not a git repository |
| `terraform.tfvars` on the PC | Untracked and git-ignored; only checked (without reading values) whether the OTP dev code is set — it is empty |

---

## 6. Critical vulnerabilities

**None found.** No exposed production credential, authentication bypass, unauthorised admin access, cross-user data access, public database, or broken encryption was found or reproduced.

---

## 7. High vulnerabilities

### H-01 — Per-IP rate limits bypassable with a forged `X-Forwarded-For`

| Field | Description |
|---|---|
| Finding ID | H-01 |
| Severity | High |
| Category | API security / rate limiting / abuse & cost |
| Affected File | `src/main/resources/application.yml`; `src/main/java/com/exiwave/identity/AuthController.java` |
| Line Number | `application.yml:65` (`server.forward-headers-strategy: framework`); `AuthController.java:120-123` (`ipHash` uses `getRemoteAddr()`) |
| Root Cause | With `forward-headers-strategy: framework`, Spring's `ForwardedHeaderFilter` replaces the client address with the **left-most** `X-Forwarded-For` value. The AWS ALB *appends* the real client IP to whatever the client sent, so the left-most value is fully controlled by the caller. Every per-IP limit is keyed on this value: OTP request (20/10 min), OTP verify (30/10 min), Firebase verify, two-step verify, register, device-link start, passkey login. |
| Exploitability | Trivial: send each request with a different `X-Forwarded-For: <random IP>`. **Reproduced locally:** without the header, OTP requests to 25 different numbers were refused after 20 (HTTP 429); with a different fake header per request, all 25 were accepted. |
| Impact | (1) **SMS pumping / toll fraud**: an attacker can make ExiWave send OTP SMS to unlimited numbers (only a 5-per-number limit remains) — direct cost to the company and possible DLT/operator penalties. (2) Distributed brute-force and sign-up abuse are no longer limited per source. Per-phone and per-account limits are unaffected. |
| Recommended Fix | Trust forwarded headers **only from the load balancer**: switch to `server.forward-headers-strategy: native` and configure Tomcat's RemoteIpValve with `server.tomcat.remoteip.internal-proxies` set to the VPC/ALB subnet range, so the **right-most untrusted** address is used. Add a global SMS budget per country/hour with an alarm, and an AWS WAF rate-based rule (see M-08). |
| Validation | Regression test: requests with a forged header from an untrusted peer must share one rate-limit bucket (expect 429 after the limit). Re-run the 25-request test against staging/production after deploy. |
| **Remediation status (2026-12-06)** | **Fixed.** `server.forward-headers-strategy` switched to `native` with Tomcat's `RemoteIpValve` (`application.yml`); a second, independently-discovered instance of the same bug in `ChatTransferController.ipHash()` (not itemized above) was fixed the same way. Regression test `RemoteIpSpoofingIT` reproduces the original bypass and proves it is closed (25 requests with a forged left-most IP and a fixed real IP now correctly cap at 20 OK / 5 `429`, and two genuinely different real IPs get independent limits). Still open: a global SMS budget per country/hour with an alarm, and the WAF rate-based rule, which is being prepared separately (see M-08). |

### H-02 — Revoked sessions keep receiving messages over an open WebSocket

| Field | Description |
|---|---|
| Finding ID | H-02 |
| Severity | High |
| Category | Session management / real-time authorization |
| Affected File | `src/main/java/com/exiwave/realtime/StompAuthInterceptor.java`; `src/main/java/com/exiwave/realtime/RealtimeRouter.java`; `src/main/java/com/exiwave/identity/AuthService.java` |
| Line Number | `StompAuthInterceptor.java:43-56` (token checked only at CONNECT); `RealtimeRouter.java:110-122` (frames routed to the device's open session with no revocation check); `AuthService.java:626-690` (logout / revoke-session / revoke-all do not close realtime sessions) |
| Root Cause | Authentication of the WebSocket is done once, at STOMP CONNECT. When a session is later revoked (logout, "log out other sessions", admin suspension, refresh-token reuse detection), nothing closes the existing STOMP session, and outbound frames are not re-checked. The connection also outlives the access token's expiry. |
| Exploitability | **Reproduced locally:** user A connected and subscribed; A logged out (REST calls then returned 401); user B sent A a message; A's open WebSocket still received the `message.new` frame. |
| Impact | A browser or phone whose session was revoked — for example after "Log out all other sessions" or an admin suspension — keeps receiving new messages (end-to-end encrypted, but that device holds the keys to read them) until the connection drops on its own. This undermines incident response for a lost or stolen device. (Revoking the **device** itself stops new deliveries to it, which limits the damage.) |
| Recommended Fix | Publish a `SessionRevoked` event from every revocation path and, in the realtime module, close the STOMP/WebSocket sessions bound to that session id (keep a `sessionId → wsSession` map, as is already done for devices). As defence in depth, re-check `TokenRevocationCheck.isActive` before delivering frames (cached), and close connections when the access token expires (the client reconnects with a fresh token). |
| Validation | Integration test: connect, revoke the session, send a message to the user → the socket must be closed and receive no frame. Same for suspension and revoke-others. |
| **Remediation status (2026-12-06)** | **Fixed.** `SessionRevocationService.invalidate()` now publishes a `DomainEvents.SessionRevoked` event from every revocation path (9 call sites in `AuthService`). A new `WebSocketSessionRegistry` tracks live STOMP sessions (registered/unregistered via a `WebSocketHandlerDecoratorFactory` in `configureWebSocketTransport`) and `RealtimeRouter` force-closes the matching session on revocation — locally if the device is on this instance, or via the existing Redis pub/sub channel if it's on another instance. A session-identity check prevents a device that reconnected with a fresh session from being wrongly disconnected by a late-arriving revocation for its old session. Regression test `SessionRevocationWebSocketIT` reproduces the original gap end-to-end (real OTP sign-up, real STOMP CONNECT, real `POST /auth/logout`) and proves the socket is now closed within 10s. |

---

## 8. Medium vulnerabilities

### M-01 — Calls described as end-to-end encrypted, but call media is not

| Field | Description |
|---|---|
| Severity / Category | Medium / Encryption claims, privacy & compliance |
| Affected File | `exiwave-web/site/privacy.html` (the "In short" box and the "Personal messages and calls are end-to-end encrypted" sentence); `src/main/resources/application.yml:213-215` (LiveKit Cloud); `web/src/lib/livekitSession.ts`, `mobile/src/modules/calls.ts` (no LiveKit E2EE key provider) |
| Root Cause | 1:1 and group calls use LiveKit Cloud as an SFU with standard WebRTC encryption (DTLS-SRTP, hop-by-hop). LiveKit's E2EE (insertable streams with a key shared through the E2E messaging channel) is not enabled, so audio/video is decrypted at LiveKit's media servers. |
| Exploitability | Not exploitable by other users; the issue is that the published promise is stronger than the implementation (LiveKit or anyone with access to that infrastructure could technically access call media). |
| Impact | Misleading privacy statement (consumer-protection / DPDP Act exposure); user trust. |
| Recommended Fix | Either (a) change the Privacy Policy to "messages are end-to-end encrypted; calls are encrypted in transit", or (b) enable LiveKit E2EE: generate a per-call key on the caller's device, send it to participants inside an E2E message, and pass it to LiveKit's `ExternalE2EEKeyProvider` on web and mobile. |
| Validation | (a) Text review. (b) Join a call with E2EE on and confirm via LiveKit's room/track info that tracks are encrypted; a participant without the key must hear/see nothing. |
| **Remediation status (2026-12-06)** | **Fixed via option (a)**, per owner decision. `privacy.html`, `terms.html`, `index.html`, `download.html`, `features.html` and `faq.html` updated so calls are described as "encrypted in transit" and messages as "end-to-end encrypted" are never conflated with calls; a new FAQ entry ("Are ExiWave calls end-to-end encrypted?") states this explicitly and contrasts it with message encryption. Re-validated against the site's own `scripts/seo-check.mjs` (697 checks, no regressions). Option (b) — real LiveKit E2EE for calls — remains open as a larger follow-up project if the owner later wants to close the gap in the implementation rather than the wording. |

### M-02 — Sender identity not bound to the message's encryption key

| Field | Description |
|---|---|
| Severity / Category | Medium / Messaging & E2E integrity |
| Affected File | `exiwave-mobile/src/features/chat/messageStore.ts` (decrypt path ~line 873); `exiwave-mobile/src/core/crypto/e2ee.ts:138-180` (`receiverSession`, `openFrom`); same logic in `exiwave-web/src/crypto/e2ee.ts` / `src/lib/store.ts` |
| Root Cause | The ciphertext header carries the sender's identity key (`ik`). The receiver derives the session from whatever `ik` the header contains and then attributes the message to the `senderId` the **server** supplies. It does not check that `ik` belongs to that sender's registered device / pinned identity. |
| Exploitability | Requires control of the ExiWave server or database (insider or breach). Such an attacker could inject a message, encrypted with a key of their choosing, that appears to come from any user. Content of genuine messages stays unreadable. |
| Impact | Message forgery / impersonation by a compromised server — the property E2E encryption is meant to protect against. |
| Recommended Fix | On receive, look up the sender device's identity key (already pinned trust-on-first-use for the "security code changed" warning) and reject or flag messages whose header `ik` does not match `senderId`/sender device. Optionally bind sender and recipient ids into the AEAD's associated data. |
| Validation | Unit test: a message whose header `ik` belongs to a different user must be shown as "couldn't verify sender" (or dropped), never as from the claimed sender. |
| **Remediation status (2026-12-06)** | **Fixed on mobile; not applied on web (documented gap).** `e2ee.ts`'s `openFrom` now returns the header's claimed sender identity key (`senderIk`) alongside the plaintext. `keyWatch.ts` adds `checkSenderIdentity(known, senderIk)`, reusing the identity keys the app already pins trust-on-first-use for the "security code changed" feature: `'unknown'` (never pinned — TOFU, accept) / `'match'` / `'mismatch'`. `messageStore.ts`'s decrypt path now treats a `'mismatch'` exactly like an undecryptable message — no content shown, no attribution trusted — rather than displaying it as genuine. `test/senderIdentity.test.ts` proves a message sealed with an attacker's key (but decrypting fine) is flagged once the real sender's key is pinned, and that a never-pinned sender is unaffected. ExiWave Web has no equivalent pinned-identity store or "security code changed" feature at all, so the check is not applied there; `exiwave-web/src/crypto/e2ee.ts`'s class comment documents this gap and what closing it would need (a persisted per-contact known-device store mirroring `keyWatch.ts`, plus UI) — treated as a real feature addition, not a one-line fix, and out of scope for this pass. |

### M-03 — No forward secrecy for long-term key compromise (no Double Ratchet)

| Field | Description |
|---|---|
| Severity / Category | Medium / Encryption design |
| Affected File | `exiwave-mobile/src/core/crypto/e2ee.ts:1-12` (documented by the team), `113-160` |
| Root Cause | Each message uses a fresh sender ephemeral key, but the receiver side always uses its long-term identity/signed-prekey (one-time prekeys only for the first message). There is no Double Ratchet, so there is no break-in recovery or full forward secrecy. |
| Exploitability | An attacker who steals a device's private keys **and** has recorded past ciphertext (e.g. from the server) can decrypt past messages to that device. |
| Impact | Larger blast radius of a device compromise than Signal-protocol messengers. |
| Recommended Fix | Plan a migration to the Double Ratchet (e.g. libsignal / a vetted implementation), versioned so old clients keep working; meanwhile rotate signed prekeys regularly and keep one-time prekeys replenished. Do not describe the scheme as "Signal-grade" until done. |
| Validation | Protocol test vectors; key-compromise simulation showing past messages stay unreadable. |
| **Remediation status (2026-12-06)** | **Deliberately deferred.** A correct Double Ratchet migration is a protocol-level rewrite of the live messaging path (new wire format, session-state storage, interop with the X3DH header already in production, a versioning/rollout plan so existing clients keep working) with real room to get subtly wrong in a way that quietly breaks message delivery or secrecy — not something to improvise without a design review and without the ability to run the mobile app end-to-end to validate it, neither of which this pass could do safely. Holding off on writing protocol code and coming back with a proper design plan, rather than guessing at something this consequential, was communicated to the owner directly. In the meantime, signed-prekey rotation and one-time-prekey replenishment (already present) remain the mitigation; the app must not describe the scheme as "Signal-grade" until this is actually implemented. |

### M-04 — ExiWave Web keeps the refresh token and private E2E keys in `localStorage`

| Field | Description |
|---|---|
| Severity / Category | Medium / Frontend token & key storage |
| Affected File | `exiwave-web/src/lib/api.ts:19-27` (session incl. refresh token), `exiwave-web/src/lib/keystore.ts:11, 34-42` (identity, signed-prekey and one-time-prekey secret keys) |
| Root Cause | `localStorage` is readable by any script running on the origin and by malicious browser extensions. |
| Exploitability | Requires an XSS on `web.exiwave.org` or a malicious extension. The site's CSP (`script-src 'self'`, no inline scripts — `infra/terraform/app.tf:158-176`) and link sanitisation make XSS hard; no XSS was found. |
| Impact | If script execution is ever achieved: full account takeover of that linked device and decryption of its messages. |
| Recommended Fix | Store the session and keys in IndexedDB encrypted with a non-extractable WebCrypto AES-GCM key (prevents simple copy-out by extensions/XSS exfiltration); keep refresh-token rotation (already present) and shorten linked-device refresh lifetime; keep the strict CSP as a release gate. |
| Validation | Check that `localStorage` no longer contains secrets; unit test the encrypted store; CSP regression check in the deploy script. |
| **Remediation status (2026-12-06)** | **Fixed for the E2E key material; the session/refresh token is unchanged (documented).** New `secureStore.ts` keeps secrets in IndexedDB, encrypted with a non-extractable AES-GCM `CryptoKey` (also stored in IndexedDB) whose raw bytes can never be exported by any script on the origin. `keystore.ts`'s identity/signed-prekey/one-time-prekey secrets now go through it (`ensureKeys`/`getIdentity`/`getReceiverKeys`/`clearKeys` are now async; the 3 call sites in `secure.ts`/`store.ts` were already inside async functions, so this needed no wider restructuring), with a one-time, transparent migration of any pre-existing plaintext `localStorage` copy (read once, re-saved encrypted, then wiped) so nobody's existing keys are orphaned. `secureStore.test.ts` (8 tests: round-trip, confirms IndexedDB holds ciphertext not plaintext, migration, `clearKeys` wipes both forms) plus the full existing suite (478 tests) pass. The session/refresh token (`api.ts`) is **left in `localStorage`, unchanged** — unlike the key material, it's read synchronously at React render time in several places (`App.tsx`'s `useState` initializer, `ConsoleApp.tsx`, every outgoing request's `Authorization` header), so moving it to IndexedDB needs an app-wide async-bootstrap rewrite (a loading state before first render, `raw()` awaiting session readiness) that this sandbox has no real browser to validate interactively; attempting it blind risked breaking sign-in for every user. Flagged as a follow-up rather than silently left as before. |

### M-05 — Weak password KDF for encrypted chat backups

| Field | Description |
|---|---|
| Severity / Category | Medium / Cryptography (backups) |
| Affected File | `exiwave-mobile/src/features/backup/crypto.ts` (`KDF_ITERATIONS = 12_000`, `deriveKey`) |
| Root Cause | The backup key is wrapped with a key derived by 12,000 iterations of salted SHA-512 — fast to brute-force on GPUs. |
| Exploitability | Anyone who obtains a backup file (server database/S3 access, the user's Google Drive, a copied local file) can try passwords offline. Backups protected only by the 64-character recovery key are not affected. |
| Impact | Disclosure of the whole chat history for users with weak backup passwords. |
| Recommended Fix | Switch to a memory-hard KDF (Argon2id via libsodium `crypto_pwhash`, or scrypt) with parameters tuned for phones; store the KDF id/parameters in the (already versioned) header so old backups still open; require a minimum password strength. |
| Validation | Unit test: old-format backups still restore; new backups record the new KDF; measured derivation time ≥ 0.5 s on a mid-range phone. |
| **Remediation status (2026-12-06)** | **Fixed.** Switched to scrypt (`@noble/hashes` — pure JS, audited, no native module to link, so it runs identically in tests, Expo Go and a release build) with N=2^15/r=8/p=1. The KDF/wrap logic was split into a new pure module, `backupKdf.ts` (no `expo-crypto` import), so it unit-tests directly under `tsx`/Node the same way `recoveryKey.ts` already did. `WrappedKey` is now a tagged union (`kdf?: 'pbkdf2'` for pre-fix backups, `kdf: 'scrypt'` for new ones); `unwrapKey` understands both, so existing backups keep restoring with no version bump. `test/backup.crypto.test.ts` proves new backups wrap/unwrap with scrypt, a wrong password is rejected, a pre-fix (no `kdf` field) backup still restores, and the derivation takes measurable (non-instant) time. Tune `SCRYPT_N`/`SCRYPT_R`/`SCRYPT_P` against a real mid-range phone before release — this sandbox could only measure it on server hardware. |

### M-06 — OTP dev code can be enabled for every number on prod; old code in git history

| Field | Description |
|---|---|
| Severity / Category | Medium / Authentication configuration |
| Affected File | `src/main/java/com/exiwave/identity/AuthService.java:131-138` (and `521-526` for change-number); `src/main/java/com/exiwave/common/config/CoreConfig.java:62-80`; `infra/terraform/terraform.tfvars.bak-before-dlt` and `terraform.tfvars.bak-before-mail` (committed) |
| Root Cause | When `EXIWAVE_OTP_TEST_NUMBERS` contains `*`, the fixed dev code signs in **any** phone number. On the prod profile this only logs a warning. Separately, two committed tfvars backups record a former fixed code and the test numbers (the `.bak-*` names are not matched by the `*.tfvars` ignore rule). |
| Exploitability | Only if an operator sets `*` again — then anyone who knows or guesses the code can sign in as any user. Current state: **dev code and test numbers are empty in the live `terraform.tfvars` (verified without reading values)**, so this is not exploitable today. |
| Impact | Full account takeover of any user while the setting is on. |
| Recommended Fix | Refuse to start on prod when `*` is used (same as the existing "no allowlist" refusal); delete the two `.bak` files, add `infra/terraform/*.tfvars*` to `.gitignore`; treat the old code as burned (never reuse it). History rewrite is optional because the code is disabled. |
| Validation | Startup test: prod profile + dev code + `*` must fail to start. `git ls-files infra/terraform` shows no tfvars backups. |
| **Remediation status (2026-12-06)** | **Fixed.** `CoreConfig.startupGuard()`'s `*`-wildcard branch now throws `IllegalStateException` on the prod profile instead of only logging a warning (the existing "no allowlist" refusal was already correct and is unchanged). 4 new unit tests in `CoreConfigStartupGuardTest` cover all four combinations (no test numbers, wildcard, explicit allowlist, dev code unset). The `.bak-before-dlt` / `.bak-before-mail` tfvars files were removed from the repo under M-09's fix, and `infra/terraform/*.tfvars.bak*` is now `.gitignore`d. |

### M-07 — Dependencies behind on security patches

| Field | Description |
|---|---|
| Severity / Category | Medium / Supply chain |
| Affected File | `exiwave/pom.xml` (parent `spring-boot-starter-parent` 3.4.5 → Tomcat 10.1.40, Spring Framework 6.2.6, Spring Security 6.4.5, Jackson 2.18.3); `exiwave-web/package-lock.json`; `exiwave-mobile/package-lock.json` |
| Root Cause | Patch releases published since April 2025 have not been taken. |
| Details | **Backend:** Tomcat 10.1.40 predates fixes for several request-handling DoS issues (e.g. multipart/parts limits and HTTP/2 reset-flood "MadeYouReset" fixed in 10.1.42–10.1.44); Spring Framework 6.2.6 and Spring Security 6.4.5 predate later 6.2.x / 6.4.x security fixes. Not confirmed against an online CVE database from this environment — run the existing OWASP `dependency-check` plugin (already in `pom.xml`) or GitHub Dependabot to get the authoritative list. **Web (production):** `react-router` / `react-router-dom` 6.30.6 — 1 High (open redirect / path handling) + 1 Moderate, fix available. **Web (dev-only tooling):** vitest/tinypool (2 Critical), vite, esbuild, ws — affect only the local dev/test server, not the deployed site. **Mobile:** 2 Critical (`cross-spawn`, `websocket-driver` — build tooling, Windows), 6 High (`ws`, `zod`, `query-string`/`decode-uri-component` via expo-router, `@expo/cli`), 8 Moderate, 1 Low. |
| Impact | Known DoS/redirect weaknesses in deployed components; build-time risk on developer machines. |
| Recommended Fix | Backend: move to the latest Spring Boot 3.4.x patch (or 3.5.x) — patch-level only, low compatibility risk, run the full test suite. Web: `npm i react-router-dom@^6.30.x-latest` (stay on v6), bump vite/vitest in a separate PR. Mobile: `npx expo install --fix` within SDK 57, then rebuild. Do **not** do a blanket major upgrade. |
| Validation | `npm audit --omit=dev` clean for production deps; `mvn -Psecurity dependency-check:check` with no High/Critical; all tests pass. |
| **Remediation status (2026-12-06)** | **Partially fixed — backend only.** `spring-boot-starter-parent` bumped `3.4.5` → `3.4.13` (latest 3.4.x patch; a patch-level move per the "no blanket major upgrade" instruction above). Verified via `mvn dependency:tree`: resolves to Tomcat 10.1.50, Spring Framework 6.2.15, Spring Security 6.4.13 — all past the DoS fixes named above. Full suite re-run after the bump: 838 unit tests + 75 integration-test classes / 229 integration tests, all passing. **Not done, and left as the owner's own follow-up:** `react-router-dom` is already at the latest 6.x release (`6.30.6` — confirmed via `npm view react-router-dom versions`; the only available fix is the major-version bump to `v7`, which the audit brief's "no broad dependency upgrades without compatibility analysis" explicitly puts out of scope here); mobile's `npx expo install --fix` was not run, since this environment has no way to rebuild and test the app afterward — recommend running it on your own machine with a full rebuild. |

### M-08 — No WAF or edge rate limiting

| Field | Description |
|---|---|
| Severity / Category | Medium / Infrastructure |
| Affected File | `infra/terraform/main.tf` (ALB `aws_lb.api`, listeners), `app.tf`, `web.tf` (CloudFront) — no `aws_wafv2_web_acl` anywhere |
| Root Cause | All abuse protection is in the application; nothing stops floods before they reach ECS. |
| Impact | Application-level rate limits (and H-01) are the only defence against credential stuffing, SMS pumping and request floods; cost and availability risk. |
| Recommended Fix | Attach an AWS WAFv2 Web ACL to the ALB with AWS Managed Rules (Common, KnownBadInputs, AmazonIpReputation) and rate-based rules on `/api/v1/auth/*` and `/api/v1/link/*` (per real client IP — WAF sees the true source). Costs ≈ USD 5/month + rules + per-request fees — needs owner approval. |
| Validation | WAF sampled requests show blocks for a scripted flood from one IP; normal app traffic unaffected. |
| **Remediation status (2026-12-06)** | **Prepared, not applied — owner decision pending.** `infra/terraform/waf.tf` added: a `REGIONAL` `aws_wafv2_web_acl` attached to `aws_lb.public` via `aws_wafv2_web_acl_association`, combining the three recommended AWS Managed Rule Groups (Common, KnownBadInputs, AmazonIpReputationList — deployed in `count` mode initially, so they can be watched against real traffic before they block anything) with rate-based rules on `/api/v1/auth/*`, `/api/v1/link/*` and an overall per-IP backstop (deployed in blocking mode from the start, since a legitimate client has no reason to approach these limits). **`terraform plan`/`terraform apply` were deliberately not run** — this sandbox has no AWS credentials and, per the audit brief, "do not modify production infrastructure without explicit approval"; the file is for review. Also note: this sandbox has no `terraform` CLI installed, so `terraform validate`/`fmt` could not be run here either — please run those yourself before `plan`. Estimated cost if applied: ≈ USD 10-20/month (see cost note in the file). CloudFront (the marketing site) is intentionally left out of this file — see the note in `waf.tf` for why. |

### M-09 — Terraform plan files (full state) committed to git

| Field | Description |
|---|---|
| Severity / Category | Medium / Secrets hygiene & infrastructure disclosure |
| Affected File | `infra/terraform/img.plan`, `img2.plan`, `split.plan` |
| Root Cause | Saved `terraform plan -out` files are zip archives that contain the full Terraform state (`tfstate`). |
| Exploitability | Anyone with repository read access. |
| Impact | Today's plan files contain **no secret values** (checked: RDS uses an AWS-managed secret, only its ARN appears; no keys/tokens matched) but they expose the full infrastructure map (account id, ARNs, subnet/security-group ids, bucket names). Future plans could capture secrets (e.g. if a password resource is added). |
| Recommended Fix | `git rm` the three files, add `*.plan` and `*.tfplan` to `.gitignore`. Keep remote state encrypted in S3 (already used). |
| Validation | `git ls-files '*.plan'` returns nothing. |
| **Remediation status (2026-12-06)** | **Fixed.** `img.plan`, `img2.plan`, `split.plan`, `terraform.tfvars.bak-before-dlt` and `terraform.tfvars.bak-before-mail` (the last two found during this remediation pass, not itemized above, but the same disclosure risk) all removed via `git rm` from both git and the working tree. `.gitignore` updated with `infra/terraform/*.plan`, `*.tfplan` and `*.tfvars.bak*`. |

---

## 9. Low vulnerabilities

| ID | Category | Affected file : line | Finding | Recommended fix | Validation | Status (2026-12-06) |
|---|---|---|---|---|---|---|
| L-01 | Information disclosure | `SecurityConfig.java:55`; `application.yml:113-118`; `application-prod.yml` | Swagger UI is off on prod, but the OpenAPI JSON at `/api-docs` is still public — a complete map of all 610 endpoints. | `springdoc.api-docs.enabled: false` in `application-prod.yml` (or require ROLE_INTERNAL). | `GET /api-docs` on prod → 404. | **Fixed.** `ProdHardeningIT` passing. |
| L-02 | CORS | `SecurityConfig.java:107-110` | `http://localhost:*` is always an allowed origin, also on prod. Bearer tokens (no cookies, `allowCredentials=false`) keep the impact low. | Add localhost only when the `dev` profile is active. | Prod preflight from `http://localhost:3000` is refused. | **Fixed.** `ProdHardeningIT` passing. |
| L-03 | SSRF | `connect/integration/OutboundHttp.java:67-94` | The SSRF guard is strong (private/loopback/link-local/CGNAT/IPv6 ULA blocked, no redirects, timeouts, size cap) but checks the DNS result and then lets the HTTP client resolve again → DNS-rebinding window. | Resolve once and connect to the validated IP (custom `HttpClient` with a fixed address + SNI/Host header). | Test with a resolver that returns a public then a private IP. | **Mitigated, not fully closed.** `networkaddress.cache.ttl` pinned to 10s in `ExiWaveApplication.main` so the guard's resolution and the HTTP client's own connect-time resolution are very likely to agree, narrowing the rebinding window from "DNS TTL" to effectively nothing in practice. The theoretically complete fix (pin the validated IP through a custom socket, independent of any later DNS lookup) is documented in `OutboundHttp`'s class javadoc as a deferred, larger rewrite — not applied this pass. |
| L-04 | Database least privilege | `infra/terraform/main.tf:73, 318` | The application connects as the RDS master user. | Create an application role with DML rights only; keep the master for Flyway migrations. | App runs with `exiwave_app` role; `DROP TABLE` as that role fails. | **Prepared, not applied.** `infra/db/create_app_role.sql` (idempotent role/grant script) and an opt-in `db_app_role_enabled` Terraform variable (default `false`, unchanged behavior) are written. Turning it on needs a manual, ordered, out-of-band step — generate a password, store it in Secrets Manager, run the SQL script against the DB as the master user, *then* flip the variable and redeploy — that this sandbox has no network path or credentials to perform. See the script's header comment for the exact sequence. |
| L-05 | CI/CD | `infra/terraform/cicd.tf:39-47`; `web.tf:325`; workflows | GitHub OIDC trust accepts any ref of the repo (`…:*`), so any branch can assume the deploy role; actions are pinned by tag, not by commit SHA. | Restrict `sub` to `…:ref:refs/heads/main` or a protected `environment:production`; pin actions to SHAs. | Assume-role from a non-main branch is denied. | **Fixed (Terraform trust), applied (action pins).** `cicd.tf`'s OIDC `sub` condition now requires `:ref:refs/heads/main` exactly; `web.tf`'s variable description updated to match. All `uses:` references in `.github/workflows/deploy.yml`, `ci.yml`, and `security-scan.yml` are pinned to resolved commit SHAs (`actions/checkout@11d5960` v4, `actions/setup-java@cf277c6` v4, `actions/upload-artifact@ea165f8` v4, `hashicorp/setup-terraform@b9cd54a` v3, `actions/cache@0057852` v4). Terraform changes are file-only — this sandbox has no `terraform` CLI or AWS credentials to plan/apply them. |
| L-06 | IAM | `infra/terraform/mail.tf:58-60`; `cicd.tf:71-76`; `main.tf:258` | `ses:SendEmail` on `*`, ECS deploy actions on `*`, `sns:Publish` on `*` (needed for direct SMS). | Scope SES to the verified identity ARN, ECS to the cluster/service ARNs. | IAM Access Analyzer shows no broad grants except SNS SMS. | **Prepared, not applied.** `mail.tf`'s `ses:SendEmail` scoped to the single verified SES identity ARN; `cicd.tf`'s ECS actions split so `DescribeServices`/`UpdateService` target one explicit service ARN and `DescribeTasks`/`ListTasks` are scoped via the `ecs:cluster` condition key (`RegisterTaskDefinition`/`DescribeTaskDefinition` stay on `*` — AWS does not support resource-level permissions for either action). `sns:Publish` on `*` is unchanged: SNS does not support resource-level restriction for sending SMS to arbitrary phone numbers, so this is accepted residual scope, not an oversight. File-only; not applied (no Terraform CLI/credentials in this sandbox). |
| L-07 | Third-party keys | `exiwave-mobile/google-services.json:18` | Firebase Android API key (public by design in every Android app). | In Google Cloud, restrict the key to the Android app (package name + signing SHA-1) and to the needed APIs. | Key usage from other packages is rejected. | **Not started — manual step required.** This is a Google Cloud Console setting (APIs & Services → Credentials → the Firebase Android key → Application restrictions: Android apps, package name + SHA-1; API restrictions: only the Firebase Installations/Auth APIs this app uses), not something in the repository, and cannot be applied from code or from this sandbox. Action for the team: open that key in the Google Cloud Console for the `exiwave` Firebase project and apply those restrictions. |
| L-08 | Abuse | `messaging/MessagingService.java:127` | Message send limit is 600/minute per user — high enough for spam floods to many recipients. | Add per-recipient and new-account limits (e.g. 60/min to non-contacts). | Load test shows spam throttled, normal chat unaffected. | **Fixed.** Added a 60/min cap per (sender, non-contact recipient) pair and a separate 60/48h blanket cap for accounts under 48h old, on top of the existing global limit. `MessageAbuseLimitsIT` (3 tests) passing; audited all existing high-volume IT tests to confirm none trip the new caps, then confirmed via full suite run. |
| L-09 | Authorization (consent) | `channels/ChannelService.java:183-190` | A channel owner can make any user a channel admin (and auto-follow them) without that user's consent. | Turn it into an invitation the user accepts. | Test: target must accept before becoming admin. | **Fixed.** `addAdmin` now creates a 7-day invite instead of granting immediately; new accept/decline/cancel/list endpoints on `ChannelController`. `ChannelAdminConsentIT` (4 tests) plus an updated existing IT passing. |
| L-10 | Mobile hardening | `exiwave-mobile/app.config.ts` | Android `allowBackup` is left at its default (on). Tokens/keys are in the Keystore-backed SecureStore, which limits the impact. | Set `android.allowBackup: false`. | `aapt dump` shows `allowBackup=false`. | **Fixed.** |
| L-11 | Brute force | `AuthService.java:153-176` | A 6-digit OTP with per-challenge attempt limits and 10 verifies/15 min/phone allows ~960 guesses/day per number (≈0.1 %/day success). | Exponential back-off per phone after repeated failed challenges; alert on many failures. | Unit test of the back-off. | **Fixed.** Regression test passing. |
| L-12 | DoS hardening | `application.yml:51-68` | No global size limit for JSON request bodies (multipart and header limits exist; per-field checks exist in services, but the body is parsed first). | Add a request-size filter (e.g. 1 MB for JSON, larger only for the upload endpoints). | 2 MB JSON to `/api/v1/messages/direct` → 413 before parsing. | **Fixed.** New `RequestBodySizeFilter` caps non-multipart bodies at 1 MB, returning the standard `ApiError` JSON envelope (413 `PAYLOAD_TOO_LARGE`). `RequestBodySizeIT` (2 tests) passing. |

---

## 10. Informational observations (things done well)

- **JWT** (`JwtService.java`): HMAC key ≥ 32 bytes enforced at startup (`CoreConfig.java:55-58`), algorithm family fixed by the key type, signature + issuer + expiry checked, per-request revocation check (`JwtAuthenticationFilter.java:41`), refresh tokens hashed, rotated, with reuse detection.
- **OTP**: codes hashed with a pepper, constant-time comparison, single use, attempt limits, resend cooldown, no account enumeration (same response for new and existing numbers). Firebase ID tokens verified (RS256 via Google certs, issuer, audience, provider `phone`, auth time ≤ 10 min).
- **Admin**: all 98 admin endpoints call `requirePlatform`/`requireSuperAdmin` on the server; refusals are audited; privilege changes are super-admin only; bootstrap admins are configured, not self-granted.
- **Organisation isolation (Connect)**: `access.require(me, orgId, Permission.X)` on 138 service entry points; every org-scoped record lookup checks the record's org.
- **SQL**: all 54 places that build SQL by concatenation only join constants or values chosen from a fixed list; user input is always a bound parameter.
- **Files**: downloads limited to sender / recipient / group member / permitted status viewer; served as `attachment` + `application/octet-stream` + `nosniff`; filenames sanitised; S3 access only via short-lived presigned URLs; content encrypted on the device.
- **WebSocket**: CONNECT requires a valid, non-revoked token; per-account connection quota; SUBSCRIBE only to the caller's own `/user/queue/events`; 128 KB frame limit; must CONNECT within 15 s.
- **Calls**: LiveKit tokens minted only for call participants, scoped to one room, identity set by the server (no impersonation).
- **Payments**: Razorpay webhook and checkout signatures verified (HMAC-SHA256, constant time); amount and currency re-checked against the stored order; replays ignored.
- **Public endpoints** (`/api/v1/public/**`): every one requires a per-object token, an organisation API key or a provider signature; push-acknowledgement tokens are HMAC'd with the server pepper.
- **Errors**: no stack traces or exception messages in responses (`include-stacktrace: never`, `include-message: never`, JSON error envelopes with a reference id).
- **Infrastructure**: RDS encrypted, private, 14-day backups, deletion protection, AWS-managed master secret; app secrets injected from Secrets Manager; `/internal/*`, `/actuator/prometheus` and `/actuator/metrics` blocked at the ALB; S3 buckets private with CloudFront OAC; HSTS, strict CSP, `frame-ancestors 'none'`, `nosniff`, `no-referrer` on the websites; CI uses OIDC (no long-lived AWS keys).
- **Mobile**: tokens in Android Keystore-backed SecureStore; signed prekeys verified; "security code changed" warning and safety-number screen.
- **Git history**: no live credentials in any of the 122 commits scanned. The only hits are a dummy database URL in a test (`OrderSystemsSecurityIT.java:24`) and the public Firebase key (L-07).

---

## 11. API endpoint security inventory

The backend exposes **610 HTTP endpoints** (plus the `/ws` STOMP endpoint):

| Authentication | Count |
|---|---|
| Bearer JWT (`ROLE_USER`) | 582 |
| Public sign-in steps (OTP, Firebase, two-step, register, refresh, logout, passkey login, device-link start/claim) | 13 |
| Public with per-request token / org API key / provider signature (`/api/v1/public/**`) | 10 |
| Internal token (`/internal/**`, also blocked at the ALB) | 5 |

| Input validation | Count |
|---|---|
| `@Valid` request body | 172 |
| Path / query parameters only | 384 |
| Request body without `@Valid` (validated by hand in the service — spot-checked: lengths and blanks are checked) | 54 |

The full per-endpoint table (method, route, authentication, permission check, input validation, data scope, rate limiting, source file:line) is in **Appendix A**. It was generated from the source by tracing each controller method into the service it calls; entries marked "Self" act only on the caller's own data (the user id comes from the verified token, never from the request).

**Rate limiting** exists on sign-in, OTP, two-step, register, device link, passkeys, message send, downloads, push acknowledgements, Exi, link-code redemption and other abuse-prone paths — but all per-IP limits are weakened by H-01.

---

## 12. Authentication assessment

| Control | Status | Evidence |
|---|---|---|
| Password hashing | OK — passwords and two-step PINs: HMAC-SHA256 with the server-side pepper, then **bcrypt cost 12**; a database leak alone cannot be used to test guesses offline | `identity/PasswordHasher.java:15-35`; used at `AuthService.java:307, 359, 428` |
| JWT algorithm restriction / signature / expiry | OK | `JwtService.java:50-62` |
| Refresh-token rotation, reuse detection, hashing | OK | `AuthService.java:566-625` |
| Logout invalidates session (REST) | OK | `AuthService.java:626-646` |
| Logout invalidates session (WebSocket) | **Fails — H-02** | reproduced |
| OTP cannot be bypassed | OK while dev code is off; **config risk M-06** | `AuthService.java:131-176` |
| Brute-force protection | Per-phone/per-account OK; per-IP **bypassable — H-01**; L-11 | reproduced |
| Account enumeration | OK — same response shape | `AuthService.java:146-149` |
| Two-step PIN | OK — 5 tries per challenge, 10/hour per account, 7-day reset wait | `AuthService.java:297-336` |
| Multi-device sessions | Listed and revocable by the user | `AuthController.java:102-118` |
| Password reset / email verification | Not applicable (phone-number accounts); business work-email codes are hashed and single-use | `connect/trust` |

## 13. Authorization assessment

- **Vertical (user → admin):** no path found. Every admin endpoint checks a platform role on the server; console route guards are not relied on.
- **Horizontal (user → other user):** messages are fetched by the caller's own device id from the token; files, backups, history-sync chunks, scheduled messages, call tokens and status media all check ownership/membership on the server.
- **Organisation → organisation:** org membership and permission checked on every Connect service method; record lookups verify the org.
- **Gaps:** L-09 (channel admin without consent). No IDOR was found in the 610 endpoints reviewed.

## 14. Database security assessment

- No SQL injection: JdbcTemplate with named/positional parameters; JPA criteria; dynamic SQL fragments are constants (§10).
- Tenant isolation enforced in code (no row-level security in Postgres — acceptable given consistent checks; consider RLS for the Connect tables as defence in depth).
- RDS: encrypted at rest, TLS enforced by default on PostgreSQL 16, private subnets, security group allows 5432 only from the app's security group, automated backups (14 days), deletion protection on prod.
- Least privilege: L-04 (application uses the master user).
- Sensitive data: phone numbers stored hashed for lookup (plus the plaintext E.164 for display, as in WhatsApp); message bodies are ciphertext only; OTP codes, refresh tokens, link and push tokens are stored hashed.

## 15. Messaging security assessment

- End-to-end encryption **is genuinely implemented** for messages: keys are generated on the device, private keys never leave it, the server stores and relays opaque ciphertext per recipient device, signed prekeys are verified, and attachments are encrypted on the device.
- Weaknesses: M-02 (sender binding), M-03 (no Double Ratchet), M-04 (web key storage), M-05 (backup KDF). Calls are not end-to-end encrypted (M-01).
- Group membership is enforced on the server for group sends and attachment downloads; removed members get no new envelopes (deliveries are computed from current membership).
- Duplicate sends are idempotent (`clientMessageId`, `Idempotency-Key` filter); replayed ciphertext would produce the same decrypted content (no ratchet counters — part of M-03).

## 16. WebSocket security assessment

Strong authentication at CONNECT, own-queue-only subscriptions, `/app/**` send prefix only, connection quotas, frame/size/time limits and allowed-origin patterns. **One gap: H-02** — revocation and token expiry are not enforced on already-open connections.

## 17. File security assessment

Upload size limits (25 MB relay, presigned multipart for large status videos), sanitised filenames, no path building from user input (storage keys are server-generated UUIDs), strict download authorization, `attachment` + `nosniff` responses, private S3 with short presigned URLs, public catalog images served with `Content-Security-Policy: default-src 'none'; sandbox` and `nosniff`. No issues found.

## 18. AWS infrastructure assessment

Good: private RDS, Secrets Manager, ALB blocks internal/metrics paths, ECS tasks accept traffic only from the ALB, S3 buckets private with OAC and server-side encryption, CloudFront with HSTS/CSP, CloudWatch logs (30-day retention) and alarms, GitHub OIDC for deploys.
Gaps: M-08 (no WAF), M-09 (plan files in git), L-04 (DB master user), L-05 (OIDC any branch), L-06 (broad IAM resources). Live account settings (CloudTrail, GuardDuty, Config, root MFA) were **not assessed** — no access from this session; recommend enabling GuardDuty and CloudTrail organisation trail if not already on.

## 19. Dependency vulnerability assessment

See M-07. Summary of `npm audit` results:

| Project | Scope | Critical | High | Moderate | Low |
|---|---|---|---|---|---|
| exiwave-web | production deps | 0 | 1 | 1 | 0 |
| exiwave-web | all incl. dev tooling | 2 | 3 | 3 | 0 |
| exiwave-mobile | production deps (includes Expo build tooling) | 2 | 6 | 8 | 1 |

Backend (Maven): Spring Boot 3.4.5 line — patch upgrade recommended; authoritative CVE list to be produced with the OWASP dependency-check plugin already configured in `pom.xml` (needs NVD access, not available from this environment).

---

## 20. Recommended remediation plan

| Phase | Items | Effort | Needs approval for |
|---|---|---|---|
| **4A — Critical** | none | — | — |
| **4B — High** | H-01 trusted-proxy fix + SMS budget alarm; H-02 close WebSocket sessions on revocation/suspension/expiry | ~1 day incl. regression tests | Backend deploy |
| **4C — Medium** | M-06 refuse `*` on prod + remove tfvars backups; M-09 remove plan files + `.gitignore`; M-07 patch upgrades (Spring Boot patch, react-router-dom, Expo `--fix`); M-02 sender-key binding (mobile + web); M-05 Argon2id backups (versioned); M-04 encrypted web key store; M-01 decide: policy wording **or** LiveKit E2EE; M-08 WAF (Terraform, cost approval); M-03 Double Ratchet → separate project | M-06/M-09/M-07 ~½ day; M-02 ~1 day; M-05/M-04 ~1–2 days each; M-01 wording 10 min / E2EE several days; M-08 ½ day; M-03 multi-week | M-08 AWS cost; M-01 product decision; mobile release for M-02/M-05 |
| **4D — Low** | L-01 … L-12 | ~1–2 days total | L-04/L-05/L-06 Terraform apply |

Every fix will ship with an automated regression test, the full backend (unit + integration), web and mobile test suites, and a re-run of the reproduction steps above. No production data will be modified; infrastructure changes are delivered as Terraform for you to review and apply.

### Remediation progress (as of 2026-12-06)

| Finding | Status |
|---|---|
| H-01 | **Fixed** — code delivered, regression test passing |
| H-02 | **Fixed** — code delivered, regression test passing |
| M-06 | **Fixed** — code delivered, regression tests passing |
| M-09 | **Fixed** — files removed, `.gitignore` updated |
| M-07 | **Partially fixed** — backend patch bump done and fully tested; react-router-dom and mobile Expo fixes left as your own follow-up (see M-07 remediation note above for why) |
| M-01 | **Fixed (wording)** — your decision; real E2E call encryption remains a separate, larger project if you want it later |
| M-08 | **Prepared, not applied** — Terraform written, awaiting your review and a `terraform apply` on your side |
| M-02 | **Fixed on mobile; documented gap on web** (web has no pinned-identity store to check against — a real feature addition, flagged for a follow-up) |
| M-03 | **Deliberately deferred** — a Double Ratchet migration needs a design review, not an improvised rewrite; communicated to you directly |
| M-04 | **Fixed for E2E keys; session token left as-is** (moving the session token needs an app-wide async-bootstrap rewrite this sandbox has no browser to validate — flagged for a follow-up) |
| M-05 | **Fixed** — scrypt KDF, old backups still restore |
| L-01, L-02, L-10, L-11, L-12 | **Fixed** |
| L-08, L-09 | **Fixed** |
| L-03 | **Mitigated** (DNS-rebinding window narrowed, not fully closed — documented) |
| L-04, L-05, L-06 | **Prepared, not applied** — Terraform/workflow files ready for your review; L-05's action-SHA pins are applied |
| L-07 | **Not started** — a manual Google Cloud Console step, cannot be done from code |

See each finding's own "Remediation status" row above for the detail behind each line.

---

## K. Tests executed during the audit

| Test | Result |
|---|---|
| Secret scan, all commits of `exiwave` (93) and `exiwave-web` (29), current mobile files | No live credentials (2 benign hits, see §10) |
| `npm audit` web / mobile | See §19 |
| Semgrep custom rules (backend, web, site, mobile) | 80 results reviewed by hand: 54 SQL sites safe, 4 `java.util.Random` uses only in games, 2 log statements log only error codes, 0 HTML-injection sinks |
| H-01 reproduction (local backend, test numbers) | Bypass confirmed |
| H-02 reproduction (local backend, two test accounts) | Frame after logout confirmed |
| Backend unit tests (current code) | 831 run, 0 failures |
| Backend integration tests (current code, local Postgres + Redis; includes authorization, org-isolation, transfer, messaging, realtime, payments and admin ITs) | **226 run, 0 failures** (BUILD SUCCESS) |

---

## Appendix A — Endpoint inventory

(Generated from the source; 610 rows.)

| # | Method | Route | Authentication | Permission check | Input validation | Data scope | Rate limit | Source |
|---|---|---|---|---|---|---|---|---|
| 1 | GET | /api/v1/admin/api-keys | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:94` |
| 2 | POST | /api/v1/admin/api-keys/{id}/revoke | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:95` |
| 3 | GET | /api/v1/admin/app/channels | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:61` |
| 4 | GET | /api/v1/admin/app/channels/{channelId}/posts | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:67` |
| 5 | POST | /api/v1/admin/app/channels/{channelId}/posts/{postId}/remove | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:82` |
| 6 | POST | /api/v1/admin/app/channels/{channelId}/restore | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:77` |
| 7 | POST | /api/v1/admin/app/channels/{channelId}/take-down | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:72` |
| 8 | GET | /api/v1/admin/app/communities | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:56` |
| 9 | GET | /api/v1/admin/app/exi-access | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `appadmin/ExiAccessAdminController.java:84` |
| 10 | PUT | /api/v1/admin/app/exi-access/grants | Bearer JWT (ROLE_USER) | Super admin; Org: WORKFLOW_EDIT | body, no @Valid | Platform-wide | yes | `appadmin/ExiAccessAdminController.java:102` |
| 11 | POST | /api/v1/admin/app/exi-access/grants/remove | Bearer JWT (ROLE_USER) | Super admin | body, no @Valid | Platform-wide |  | `appadmin/ExiAccessAdminController.java:117` |
| 12 | GET | /api/v1/admin/app/exi-access/people | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `appadmin/ExiAccessAdminController.java:44` |
| 13 | POST | /api/v1/admin/app/exi-access/people/{userId}/give | Bearer JWT (ROLE_USER) | Super admin | body, no @Valid | Platform-wide |  | `appadmin/ExiAccessAdminController.java:70` |
| 14 | POST | /api/v1/admin/app/exi-access/people/{userId}/remove | Bearer JWT (ROLE_USER) | Super admin | body, no @Valid | Platform-wide |  | `appadmin/ExiAccessAdminController.java:59` |
| 15 | PUT | /api/v1/admin/app/exi-access/settings | Bearer JWT (ROLE_USER) | Super admin; Org: MEMBERS_MANAGE | body, no @Valid | Platform-wide |  | `appadmin/ExiAccessAdminController.java:91` |
| 16 | GET | /api/v1/admin/app/game-bans | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:112` |
| 17 | POST | /api/v1/admin/app/game-bans | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:117` |
| 18 | POST | /api/v1/admin/app/game-bans/{userId}/lift | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:122` |
| 19 | GET | /api/v1/admin/app/games | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:97` |
| 20 | GET | /api/v1/admin/app/games/{game}/leaderboard | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:102` |
| 21 | POST | /api/v1/admin/app/games/{game}/ratings/{userId}/reset | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:107` |
| 22 | GET | /api/v1/admin/app/groups | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:39` |
| 23 | GET | /api/v1/admin/app/groups/{groupId} | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:45` |
| 24 | POST | /api/v1/admin/app/groups/{groupId}/remove | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:51` |
| 25 | GET | /api/v1/admin/app/overview | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:27` |
| 26 | GET | /api/v1/admin/app/people/{userId} | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:33` |
| 27 | GET | /api/v1/admin/app/status/reported | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:87` |
| 28 | POST | /api/v1/admin/app/status/{statusId}/remove | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:92` |
| 29 | GET | /api/v1/admin/app/switches | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `appadmin/AppAdminController.java:127` |
| 30 | PUT | /api/v1/admin/app/switches/{key} | Bearer JWT (ROLE_USER) | Super admin | body, no @Valid | Platform-wide |  | `appadmin/AppAdminController.java:132` |
| 31 | GET | /api/v1/admin/audit | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:100` |
| 32 | GET | /api/v1/admin/business-accounts | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/BusinessController.java:155` |
| 33 | POST | /api/v1/admin/business-accounts/{businessId}/plan/complimentary | Bearer JWT (ROLE_USER) | Super admin | @Valid | Platform-wide |  | `connect/trust/TrustController.java:205` |
| 34 | GET | /api/v1/admin/business-accounts/{businessId}/tick/history | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:200` |
| 35 | POST | /api/v1/admin/business-accounts/{businessId}/tick/{action} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/trust/TrustController.java:194` |
| 36 | POST | /api/v1/admin/business-accounts/{id}/suspend | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:164` |
| 37 | POST | /api/v1/admin/business-accounts/{id}/unsuspend | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:167` |
| 38 | POST | /api/v1/admin/business-accounts/{id}/verify | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `connect/web/BusinessController.java:161` |
| 39 | GET | /api/v1/admin/business-verification/requests | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:168` |
| 40 | GET | /api/v1/admin/business-verification/requests/{requestId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:174` |
| 41 | POST | /api/v1/admin/business-verification/requests/{requestId}/approve | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `connect/trust/TrustController.java:179` |
| 42 | POST | /api/v1/admin/business-verification/requests/{requestId}/reject | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `connect/trust/TrustController.java:184` |
| 43 | POST | /api/v1/admin/business-verification/requests/{requestId}/request-info | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `connect/trust/TrustController.java:189` |
| 44 | GET | /api/v1/admin/business-verification/summary | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:165` |
| 45 | GET | /api/v1/admin/connectors | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:92` |
| 46 | GET | /api/v1/admin/executions | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:87` |
| 47 | GET | /api/v1/admin/forwards/{originId} | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `trace/TraceController.java:58` |
| 48 | GET | /api/v1/admin/industries | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/industry/IndustryController.java:38` |
| 49 | POST | /api/v1/admin/industries | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/industry/IndustryController.java:41` |
| 50 | PATCH | /api/v1/admin/industries/{code} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/industry/IndustryController.java:46` |
| 51 | GET | /api/v1/admin/notifications | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:97` |
| 52 | GET | /api/v1/admin/organizations | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/AdminController.java:67` |
| 53 | POST | /api/v1/admin/organizations | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/web/AdminController.java:68` |
| 54 | GET | /api/v1/admin/organizations/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/AdminController.java:69` |
| 55 | POST | /api/v1/admin/organizations/{id}/admins | Bearer JWT (ROLE_USER) | Platform admin | @Valid | Platform-wide |  | `connect/web/AdminController.java:71` |
| 56 | POST | /api/v1/admin/organizations/{id}/status | Bearer JWT (ROLE_USER) | Platform admin | @Valid | Platform-wide |  | `connect/web/AdminController.java:70` |
| 57 | GET | /api/v1/admin/overview | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:64` |
| 58 | GET | /api/v1/admin/people/{userId}/data | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `trace/TraceController.java:52` |
| 59 | GET | /api/v1/admin/pricing | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `connect/pricing/PricingController.java:22` |
| 60 | PUT | /api/v1/admin/pricing/{code} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/pricing/PricingController.java:25` |
| 61 | GET | /api/v1/admin/services | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:93` |
| 62 | GET | /api/v1/admin/sip/audit | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:113` |
| 63 | GET | /api/v1/admin/sip/dashboard | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:32` |
| 64 | GET | /api/v1/admin/sip/detections | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:40` |
| 65 | GET | /api/v1/admin/sip/incidents | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:47` |
| 66 | GET | /api/v1/admin/sip/incidents/{id} | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:53` |
| 67 | PATCH | /api/v1/admin/sip/incidents/{id} | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `sip/SipAdminController.java:58` |
| 68 | GET | /api/v1/admin/sip/policies | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:82` |
| 69 | DELETE | /api/v1/admin/sip/policies/{key} | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:95` |
| 70 | PUT | /api/v1/admin/sip/policies/{key} | Bearer JWT (ROLE_USER) | Super admin | body, no @Valid | Platform-wide |  | `sip/SipAdminController.java:88` |
| 71 | GET | /api/v1/admin/sip/reports | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:65` |
| 72 | POST | /api/v1/admin/sip/reports/{id}/decision | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `sip/SipAdminController.java:77` |
| 73 | GET | /api/v1/admin/sip/reports/{id}/evidence | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `sip/SipAdminController.java:71` |
| 74 | GET | /api/v1/admin/sip/retention | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:101` |
| 75 | PUT | /api/v1/admin/sip/retention | Bearer JWT (ROLE_USER) | Super admin | body, no @Valid | Platform-wide |  | `sip/SipAdminController.java:108` |
| 76 | GET | /api/v1/admin/sip/trust | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:118` |
| 77 | PUT | /api/v1/admin/sip/trust/{userId}/classification | Bearer JWT (ROLE_USER) | Super admin | @Valid | Platform-wide |  | `sip/SipAdminController.java:126` |
| 78 | GET | /api/v1/admin/sip/urls | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `sip/SipAdminController.java:132` |
| 79 | POST | /api/v1/admin/sip/urls | Bearer JWT (ROLE_USER) | Platform admin; Org: TASK_MANAGE | @Valid | Platform-wide |  | `sip/SipAdminController.java:139` |
| 80 | DELETE | /api/v1/admin/sip/urls/{id} | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `sip/SipAdminController.java:144` |
| 81 | GET | /api/v1/admin/users | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/AdminController.java:78` |
| 82 | GET | /api/v1/admin/users/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/AdminController.java:79` |
| 83 | PUT | /api/v1/admin/users/{id}/platform-role | Bearer JWT (ROLE_USER) | Super admin | body, no @Valid | Platform-wide |  | `connect/web/AdminController.java:80` |
| 84 | POST | /api/v1/admin/users/{id}/suspension | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `connect/web/AdminController.java:81` |
| 85 | GET | /api/v1/admin/verification/communities/{circleId}/history | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:144` |
| 86 | POST | /api/v1/admin/verification/communities/{circleId}/{action:suspend|reinstate|revoke|reconfirm} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:138` |
| 87 | GET | /api/v1/admin/verification/requests | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:110` |
| 88 | GET | /api/v1/admin/verification/requests/{requestId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:120` |
| 89 | POST | /api/v1/admin/verification/requests/{requestId}/approve | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:123` |
| 90 | POST | /api/v1/admin/verification/requests/{requestId}/reject | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:128` |
| 91 | POST | /api/v1/admin/verification/requests/{requestId}/request-info | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:133` |
| 92 | GET | /api/v1/admin/verification/summary | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:107` |
| 93 | GET | /api/v1/admin/workflows | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:84` |
| 94 | POST | /api/v1/admin/workflows/{id}/disable | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `connect/web/AdminController.java:85` |
| 95 | POST | /api/v1/admin/workflows/{id}/enable | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/web/AdminController.java:86` |
| 96 | POST | /api/v1/admin/workflows/{workflowId}/plan/complimentary | Bearer JWT (ROLE_USER) | Super admin | @Valid | Platform-wide |  | `connect/trust/TrustController.java:141` |
| 97 | GET | /api/v1/assistant/allowances | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `assistant/AssistantController.java:63` |
| 98 | POST | /api/v1/assistant/ask | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `assistant/AssistantController.java:24` |
| 99 | GET | /api/v1/assistant/capabilities | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `assistant/AssistantController.java:51` |
| 100 | POST | /api/v1/assistant/confirm/{confirmationId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `assistant/AssistantController.java:68` |
| 101 | GET | /api/v1/assistant/dates | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `assistant/ImportantDateController.java:21` |
| 102 | POST | /api/v1/assistant/dates | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `assistant/ImportantDateController.java:22` |
| 103 | DELETE | /api/v1/assistant/dates/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `assistant/ImportantDateController.java:24` |
| 104 | PUT | /api/v1/assistant/dates/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `assistant/ImportantDateController.java:23` |
| 105 | GET | /api/v1/assistant/images/quota | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `assistant/AssistantController.java:57` |
| 106 | POST | /api/v1/assistant/rewrite | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `assistant/AssistantController.java:34` |
| 107 | GET | /api/v1/assistant/status | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `assistant/AssistantController.java:45` |
| 108 | POST | /api/v1/assistant/summarize | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `assistant/AssistantController.java:39` |
| 109 | POST | /api/v1/assistant/translate | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `assistant/AssistantController.java:29` |
| 110 | POST | /api/v1/auth/firebase/verify | None (public sign-in step) | Request token/HMAC/API key | @Valid | Caller / resource members | yes | `identity/AuthController.java:50` |
| 111 | POST | /api/v1/auth/logout | None (public sign-in step) | n/a | path/query only | Caller / resource members |  | `identity/AuthController.java:94` |
| 112 | POST | /api/v1/auth/otp/request | None (public sign-in step) | n/a | @Valid | Caller / resource members | yes | `identity/AuthController.java:38` |
| 113 | POST | /api/v1/auth/otp/verify | None (public sign-in step) | n/a | @Valid | Caller / resource members | yes | `identity/AuthController.java:44` |
| 114 | GET | /api/v1/auth/passkeys | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `identity/passkey/PasskeyController.java:37` |
| 115 | POST | /api/v1/auth/passkeys/login | None (public sign-in step) | n/a | @Valid | Caller / resource members | yes | `identity/passkey/PasskeyController.java:54` |
| 116 | POST | /api/v1/auth/passkeys/login/options | None (public sign-in step) | n/a | @Valid | Caller / resource members | yes | `identity/passkey/PasskeyController.java:48` |
| 117 | POST | /api/v1/auth/passkeys/register | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `identity/passkey/PasskeyController.java:31` |
| 118 | POST | /api/v1/auth/passkeys/register/options | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `identity/passkey/PasskeyController.java:25` |
| 119 | DELETE | /api/v1/auth/passkeys/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/passkey/PasskeyController.java:42` |
| 120 | POST | /api/v1/auth/password/login | None (public sign-in step) | n/a | @Valid | Caller / resource members | yes | `identity/AuthController.java:32` |
| 121 | POST | /api/v1/auth/refresh | None (public sign-in step) | n/a | path/query only | Caller / resource members |  | `identity/AuthController.java:88` |
| 122 | POST | /api/v1/auth/register | None (public sign-in step) | n/a | @Valid | Caller / resource members | yes | `identity/AuthController.java:26` |
| 123 | GET | /api/v1/auth/sessions | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/AuthController.java:102` |
| 124 | POST | /api/v1/auth/sessions/revoke-others | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/AuthController.java:113` |
| 125 | DELETE | /api/v1/auth/sessions/{sessionId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/AuthController.java:107` |
| 126 | DELETE | /api/v1/auth/two-step | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/AuthController.java:75` |
| 127 | PUT | /api/v1/auth/two-step | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `identity/AuthController.java:68` |
| 128 | POST | /api/v1/auth/two-step/check | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `identity/AuthController.java:82` |
| 129 | POST | /api/v1/auth/two-step/forgot | None (public sign-in step) | n/a | @Valid | Caller / resource members |  | `identity/AuthController.java:62` |
| 130 | POST | /api/v1/auth/two-step/verify | None (public sign-in step) | n/a | @Valid | Caller / resource members | yes | `identity/AuthController.java:56` |
| 131 | GET | /api/v1/backups/manifests | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `backup/BackupController.java:24` |
| 132 | POST | /api/v1/backups/manifests | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `backup/BackupController.java:23` |
| 133 | DELETE | /api/v1/backups/manifests/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `backup/BackupController.java:25` |
| 134 | DELETE | /api/v1/backups/me | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `backup/ChatBackupController.java:59` |
| 135 | GET | /api/v1/backups/me | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `backup/ChatBackupController.java:48` |
| 136 | PUT | /api/v1/backups/me | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `backup/ChatBackupController.java:38` |
| 137 | GET | /api/v1/backups/me/info | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `backup/ChatBackupController.java:32` |
| 138 | GET | /api/v1/backups/me/media | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `backup/ChatBackupController.java:65` |
| 139 | DELETE | /api/v1/backups/me/media/{mediaId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `backup/ChatBackupController.java:92` |
| 140 | GET | /api/v1/backups/me/media/{mediaId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `backup/ChatBackupController.java:81` |
| 141 | PUT | /api/v1/backups/me/media/{mediaId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `backup/ChatBackupController.java:71` |
| 142 | GET | /api/v1/backups/restore-check | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `backup/BackupController.java:26` |
| 143 | GET | /api/v1/business-verification/requests/{requestId}/evidence/{evidenceId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:97` |
| 144 | GET | /api/v1/businesses | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:136` |
| 145 | GET | /api/v1/businesses/by-user/{userId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `connect/web/BusinessController.java:142` |
| 146 | POST | /api/v1/businesses/by-user/{userId}/report | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `connect/trust/TrustController.java:157` |
| 147 | GET | /api/v1/businesses/{handle} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `connect/web/BusinessController.java:151` |
| 148 | GET | /api/v1/businesses/{handle}/shop | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:145` |
| 149 | POST | /api/v1/call-links | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members | yes | `calls/link/CallLinkController.java:20` |
| 150 | DELETE | /api/v1/call-links/id/{id} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `calls/link/CallLinkController.java:46` |
| 151 | GET | /api/v1/call-links/mine | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/link/CallLinkController.java:25` |
| 152 | GET | /api/v1/call-links/{token} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `calls/link/CallLinkController.java:30` |
| 153 | POST | /api/v1/call-links/{token}/join | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `calls/link/CallLinkController.java:35` |
| 154 | POST | /api/v1/call-links/{token}/leave | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `calls/link/CallLinkController.java:40` |
| 155 | POST | /api/v1/calls | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `calls/CallController.java:44` |
| 156 | GET | /api/v1/calls/current | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/CallController.java:49` |
| 157 | GET | /api/v1/calls/history | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/CallController.java:54` |
| 158 | POST | /api/v1/calls/history/clear | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/CallController.java:38` |
| 159 | POST | /api/v1/calls/history/delete | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `calls/CallController.java:32` |
| 160 | GET | /api/v1/calls/ice-servers | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/CallController.java:61` |
| 161 | GET | /api/v1/calls/livekit/selftest | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `calls/CallController.java:66` |
| 162 | GET | /api/v1/calls/{callId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/CallController.java:78` |
| 163 | POST | /api/v1/calls/{callId}/accept | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/CallController.java:83` |
| 164 | PUT | /api/v1/calls/{callId}/captions/consent | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `calls/CallController.java:101` |
| 165 | POST | /api/v1/calls/{callId}/captions/translate | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `calls/CallController.java:107` |
| 166 | POST | /api/v1/calls/{callId}/connected | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/CallController.java:121` |
| 167 | POST | /api/v1/calls/{callId}/decline | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `calls/CallController.java:88` |
| 168 | POST | /api/v1/calls/{callId}/end | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `calls/CallController.java:126` |
| 169 | GET | /api/v1/calls/{callId}/livekit | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `calls/CallController.java:72` |
| 170 | POST | /api/v1/calls/{callId}/quality | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `calls/CallController.java:114` |
| 171 | POST | /api/v1/calls/{callId}/ringing | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `calls/CallController.java:95` |
| 172 | POST | /api/v1/calls/{callId}/signal | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `calls/CallController.java:131` |
| 173 | POST | /api/v1/channels | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `channels/ChannelController.java:29` |
| 174 | GET | /api/v1/channels/directory | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:34` |
| 175 | GET | /api/v1/channels/mine | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:40` |
| 176 | GET | /api/v1/channels/verification/queue | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:150` |
| 177 | POST | /api/v1/channels/verification/{requestId}/decision | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `channels/ChannelController.java:156` |
| 178 | DELETE | /api/v1/channels/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:55` |
| 179 | GET | /api/v1/channels/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:43` |
| 180 | PATCH | /api/v1/channels/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `channels/ChannelController.java:46` |
| 181 | POST | /api/v1/channels/{id}/admins | Bearer JWT (ROLE_USER) | Owner/member check | body, no @Valid | Caller / resource members |  | `channels/ChannelController.java:69` |
| 182 | DELETE | /api/v1/channels/{id}/admins/{userId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `channels/ChannelController.java:74` |
| 183 | DELETE | /api/v1/channels/{id}/follow | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:61` |
| 184 | PATCH | /api/v1/channels/{id}/follow | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `channels/ChannelController.java:64` |
| 185 | POST | /api/v1/channels/{id}/follow | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `channels/ChannelController.java:58` |
| 186 | GET | /api/v1/channels/{id}/followers | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `channels/ChannelController.java:128` |
| 187 | GET | /api/v1/channels/{id}/posts | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:79` |
| 188 | POST | /api/v1/channels/{id}/posts | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `channels/ChannelController.java:85` |
| 189 | DELETE | /api/v1/channels/{id}/posts/{postId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `channels/ChannelController.java:95` |
| 190 | PATCH | /api/v1/channels/{id}/posts/{postId} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `channels/ChannelController.java:90` |
| 191 | GET | /api/v1/channels/{id}/posts/{postId}/image | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:107` |
| 192 | PUT | /api/v1/channels/{id}/posts/{postId}/image | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `channels/ChannelController.java:100` |
| 193 | DELETE | /api/v1/channels/{id}/posts/{postId}/reaction | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `channels/ChannelController.java:119` |
| 194 | PUT | /api/v1/channels/{id}/posts/{postId}/reaction | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `channels/ChannelController.java:114` |
| 195 | POST | /api/v1/channels/{id}/reopen | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:52` |
| 196 | DELETE | /api/v1/channels/{id}/verification | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `channels/ChannelController.java:145` |
| 197 | GET | /api/v1/channels/{id}/verification | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `channels/ChannelController.java:134` |
| 198 | POST | /api/v1/channels/{id}/verification | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members | yes | `channels/ChannelController.java:139` |
| 199 | DELETE | /api/v1/channels/{id}/verified | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `channels/ChannelController.java:162` |
| 200 | GET | /api/v1/chat-settings | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `messaging/chatsettings/ChatSettingsController.java:18` |
| 201 | PATCH | /api/v1/chat-settings/{conversationKey} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `messaging/chatsettings/ChatSettingsController.java:24` |
| 202 | POST | /api/v1/chat-transfer | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `transfer/ChatTransferController.java:33` |
| 203 | POST | /api/v1/chat-transfer/join | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `transfer/ChatTransferController.java:38` |
| 204 | DELETE | /api/v1/chat-transfer/{code} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `transfer/ChatTransferController.java:43` |
| 205 | GET | /api/v1/circles | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:111` |
| 206 | POST | /api/v1/circles | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `circles/CircleController.java:108` |
| 207 | GET | /api/v1/circles/search | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:117` |
| 208 | DELETE | /api/v1/circles/{circleId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:130` |
| 209 | GET | /api/v1/circles/{circleId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:124` |
| 210 | PATCH | /api/v1/circles/{circleId} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `circles/CircleController.java:127` |
| 211 | POST | /api/v1/circles/{circleId}/accept | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:143` |
| 212 | POST | /api/v1/circles/{circleId}/announcements | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:134` |
| 213 | POST | /api/v1/circles/{circleId}/decline | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:146` |
| 214 | GET | /api/v1/circles/{circleId}/groups | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:43` |
| 215 | POST | /api/v1/circles/{circleId}/groups | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `circles/CircleController.java:48` |
| 216 | POST | /api/v1/circles/{circleId}/groups/new | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `circles/CircleController.java:53` |
| 217 | DELETE | /api/v1/circles/{circleId}/groups/{groupId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:58` |
| 218 | GET | /api/v1/circles/{circleId}/groups/{groupId}/avatar | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:65` |
| 219 | POST | /api/v1/circles/{circleId}/groups/{groupId}/join | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `circles/CircleController.java:103` |
| 220 | DELETE | /api/v1/circles/{circleId}/image/{kind} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:90` |
| 221 | GET | /api/v1/circles/{circleId}/image/{kind} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:83` |
| 222 | PUT | /api/v1/circles/{circleId}/image/{kind} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `circles/CircleController.java:73` |
| 223 | POST | /api/v1/circles/{circleId}/invites | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `circles/CircleController.java:140` |
| 224 | GET | /api/v1/circles/{circleId}/items | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:161` |
| 225 | POST | /api/v1/circles/{circleId}/items | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `circles/CircleController.java:158` |
| 226 | DELETE | /api/v1/circles/{circleId}/items/{itemId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:170` |
| 227 | PATCH | /api/v1/circles/{circleId}/items/{itemId} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `circles/CircleController.java:167` |
| 228 | POST | /api/v1/circles/{circleId}/leave | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:149` |
| 229 | GET | /api/v1/circles/{circleId}/members | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:137` |
| 230 | GET | /api/v1/circles/{circleId}/members/page | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/CircleController.java:97` |
| 231 | DELETE | /api/v1/circles/{circleId}/members/{userId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:152` |
| 232 | PUT | /api/v1/circles/{circleId}/members/{userId}/role | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/CircleController.java:155` |
| 233 | GET | /api/v1/circles/{circleId}/verification | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:38` |
| 234 | POST | /api/v1/circles/{circleId}/verification/email | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `circles/verification/CommunityVerificationController.java:44` |
| 235 | POST | /api/v1/circles/{circleId}/verification/email/confirm | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `circles/verification/CommunityVerificationController.java:50` |
| 236 | POST | /api/v1/circles/{circleId}/verification/requests | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `circles/verification/CommunityVerificationController.java:56` |
| 237 | GET | /api/v1/connect/channels | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/channel/ConnectChannelController.java:23` |
| 238 | GET | /api/v1/connect/inbox | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:174` |
| 239 | POST | /api/v1/connect/inbox/{id}/read | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:175` |
| 240 | GET | /api/v1/connect/industries | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/industry/IndustryController.java:28` |
| 241 | GET | /api/v1/connect/invitations | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:67` |
| 242 | POST | /api/v1/connect/invitations/{id}/accept | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:68` |
| 243 | GET | /api/v1/connect/me | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:66` |
| 244 | GET | /api/v1/connect/my-requests | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:172` |
| 245 | GET | /api/v1/connect/my-requests/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:173` |
| 246 | GET | /api/v1/connect/node-types | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:70` |
| 247 | GET | /api/v1/connect/orgs/{orgId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:83` |
| 248 | PATCH | /api/v1/connect/orgs/{orgId} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/web/ConnectController.java:84` |
| 249 | GET | /api/v1/connect/orgs/{orgId}/alerts | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/AlertController.java:23` |
| 250 | GET | /api/v1/connect/orgs/{orgId}/analytics | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `connect/analytics/BusinessAnalyticsController.java:21` |
| 251 | GET | /api/v1/connect/orgs/{orgId}/api-keys | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:159` |
| 252 | POST | /api/v1/connect/orgs/{orgId}/api-keys | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/web/ConnectController.java:160` |
| 253 | POST | /api/v1/connect/orgs/{orgId}/api-keys/{id}/revoke | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:162` |
| 254 | POST | /api/v1/connect/orgs/{orgId}/api-keys/{id}/rotate | Bearer JWT (ROLE_USER) | Org: APIKEY_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:161` |
| 255 | GET | /api/v1/connect/orgs/{orgId}/approvals | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/approval/ApprovalController.java:18` |
| 256 | GET | /api/v1/connect/orgs/{orgId}/approvals/counts | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/approval/ApprovalController.java:24` |
| 257 | GET | /api/v1/connect/orgs/{orgId}/approvals/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/approval/ApprovalController.java:25` |
| 258 | POST | /api/v1/connect/orgs/{orgId}/approvals/{id}/decision | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `connect/approval/ApprovalController.java:26` |
| 259 | POST | /api/v1/connect/orgs/{orgId}/approvals/{id}/delegate | Bearer JWT (ROLE_USER) | Org: WORKFLOW_VIEW | body, no @Valid | Organization |  | `connect/approval/ApprovalController.java:28` |
| 260 | GET | /api/v1/connect/orgs/{orgId}/audit | Bearer JWT (ROLE_USER) | Org: AUDIT_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:163` |
| 261 | GET | /api/v1/connect/orgs/{orgId}/business-accounts | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:80` |
| 262 | POST | /api/v1/connect/orgs/{orgId}/business-accounts | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/web/BusinessController.java:83` |
| 263 | GET | /api/v1/connect/orgs/{orgId}/business-accounts/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:86` |
| 264 | PATCH | /api/v1/connect/orgs/{orgId}/business-accounts/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/web/BusinessController.java:89` |
| 265 | POST | /api/v1/connect/orgs/{orgId}/business-accounts/{id}/rotate-keys | Bearer JWT (ROLE_USER) | Org: ORG_MANAGE | path/query only | Organization |  | `connect/web/BusinessController.java:92` |
| 266 | PUT | /api/v1/connect/orgs/{orgId}/catalog/images | Bearer JWT (ROLE_USER) | Org: SERVICE_MANAGE | path/query only | Organization | yes | `connect/web/BusinessController.java:48` |
| 267 | GET | /api/v1/connect/orgs/{orgId}/catalog/items | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:96` |
| 268 | POST | /api/v1/connect/orgs/{orgId}/catalog/items | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/web/BusinessController.java:104` |
| 269 | DELETE | /api/v1/connect/orgs/{orgId}/catalog/items/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:113` |
| 270 | GET | /api/v1/connect/orgs/{orgId}/catalog/items/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:107` |
| 271 | PUT | /api/v1/connect/orgs/{orgId}/catalog/items/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/web/BusinessController.java:110` |
| 272 | GET | /api/v1/connect/orgs/{orgId}/catalog/sources | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:118` |
| 273 | POST | /api/v1/connect/orgs/{orgId}/catalog/sources | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/web/BusinessController.java:121` |
| 274 | DELETE | /api/v1/connect/orgs/{orgId}/catalog/sources/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:127` |
| 275 | PUT | /api/v1/connect/orgs/{orgId}/catalog/sources/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/web/BusinessController.java:124` |
| 276 | POST | /api/v1/connect/orgs/{orgId}/catalog/sources/{id}/preview | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `connect/web/BusinessController.java:130` |
| 277 | POST | /api/v1/connect/orgs/{orgId}/catalog/sources/{id}/sync | Bearer JWT (ROLE_USER) | Org: SERVICE_MANAGE | path/query only | Organization |  | `connect/web/BusinessController.java:133` |
| 278 | GET | /api/v1/connect/orgs/{orgId}/channels | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/channel/ConnectChannelController.java:27` |
| 279 | GET | /api/v1/connect/orgs/{orgId}/connectors | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:137` |
| 280 | POST | /api/v1/connect/orgs/{orgId}/connectors | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/web/ConnectController.java:138` |
| 281 | GET | /api/v1/connect/orgs/{orgId}/connectors/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:139` |
| 282 | PUT | /api/v1/connect/orgs/{orgId}/connectors/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/web/ConnectController.java:140` |
| 283 | GET | /api/v1/connect/orgs/{orgId}/connectors/{id}/calls | Bearer JWT (ROLE_USER) | Org: CONNECTOR_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:144` |
| 284 | POST | /api/v1/connect/orgs/{orgId}/connectors/{id}/disable | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:142` |
| 285 | POST | /api/v1/connect/orgs/{orgId}/connectors/{id}/enable | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:143` |
| 286 | POST | /api/v1/connect/orgs/{orgId}/connectors/{id}/test | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | path/query only | Organization | yes | `connect/web/ConnectController.java:141` |
| 287 | GET | /api/v1/connect/orgs/{orgId}/conversations | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConversationController.java:25` |
| 288 | GET | /api/v1/connect/orgs/{orgId}/conversations/counts | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/web/ConversationController.java:32` |
| 289 | GET | /api/v1/connect/orgs/{orgId}/conversations/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConversationController.java:35` |
| 290 | POST | /api/v1/connect/orgs/{orgId}/conversations/{id}/ask-to-end | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | path/query only | Organization |  | `connect/web/ConversationController.java:62` |
| 291 | POST | /api/v1/connect/orgs/{orgId}/conversations/{id}/close | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | @Valid | Organization |  | `connect/web/ConversationController.java:67` |
| 292 | GET | /api/v1/connect/orgs/{orgId}/conversations/{id}/photos/{photoId} | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/web/ConversationController.java:52` |
| 293 | POST | /api/v1/connect/orgs/{orgId}/conversations/{id}/products | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | @Valid | Organization |  | `connect/web/ConversationController.java:45` |
| 294 | POST | /api/v1/connect/orgs/{orgId}/conversations/{id}/reply | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | @Valid | Organization |  | `connect/web/ConversationController.java:40` |
| 295 | GET | /api/v1/connect/orgs/{orgId}/customer-links | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/web/AlertController.java:29` |
| 296 | POST | /api/v1/connect/orgs/{orgId}/customer-links/codes | Bearer JWT (ROLE_USER) | Org: ORG_MANAGE | @Valid | Organization |  | `connect/web/AlertController.java:35` |
| 297 | POST | /api/v1/connect/orgs/{orgId}/customer-links/{id}/revoke | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/AlertController.java:40` |
| 298 | GET | /api/v1/connect/orgs/{orgId}/dashboard | Bearer JWT (ROLE_USER) | Org: EXECUTION_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:85` |
| 299 | GET | /api/v1/connect/orgs/{orgId}/executions | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:117` |
| 300 | GET | /api/v1/connect/orgs/{orgId}/executions/export | Bearer JWT (ROLE_USER) | Org: EXECUTION_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:125` |
| 301 | GET | /api/v1/connect/orgs/{orgId}/executions/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:131` |
| 302 | POST | /api/v1/connect/orgs/{orgId}/executions/{id}/cancel | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:134` |
| 303 | POST | /api/v1/connect/orgs/{orgId}/executions/{id}/resume | Bearer JWT (ROLE_USER) | Org: EXECUTION_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:133` |
| 304 | POST | /api/v1/connect/orgs/{orgId}/executions/{id}/retry | Bearer JWT (ROLE_USER) | Org: EXECUTION_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:132` |
| 305 | GET | /api/v1/connect/orgs/{orgId}/inbox | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/inbox/InboxController.java:27` |
| 306 | GET | /api/v1/connect/orgs/{orgId}/inbox/conversations/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/inbox/InboxController.java:41` |
| 307 | POST | /api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/assign | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:46` |
| 308 | POST | /api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/department | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:51` |
| 309 | DELETE | /api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/escalate | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | path/query only | Organization |  | `connect/inbox/InboxController.java:76` |
| 310 | POST | /api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/escalate | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:71` |
| 311 | POST | /api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/notes | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:66` |
| 312 | POST | /api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/priority | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:56` |
| 313 | PUT | /api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/tags | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `connect/inbox/InboxController.java:61` |
| 314 | GET | /api/v1/connect/orgs/{orgId}/inbox/counts | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/inbox/InboxController.java:38` |
| 315 | GET | /api/v1/connect/orgs/{orgId}/inbox/departments | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/inbox/InboxController.java:94` |
| 316 | POST | /api/v1/connect/orgs/{orgId}/inbox/departments | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:100` |
| 317 | POST | /api/v1/connect/orgs/{orgId}/inbox/departments/defaults | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | path/query only | Organization |  | `connect/inbox/InboxController.java:97` |
| 318 | DELETE | /api/v1/connect/orgs/{orgId}/inbox/departments/{id} | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | path/query only | Organization |  | `connect/inbox/InboxController.java:110` |
| 319 | PUT | /api/v1/connect/orgs/{orgId}/inbox/departments/{id} | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:105` |
| 320 | GET | /api/v1/connect/orgs/{orgId}/inbox/me/status | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/inbox/InboxController.java:81` |
| 321 | PUT | /api/v1/connect/orgs/{orgId}/inbox/me/status | Bearer JWT (ROLE_USER) | Platform admin | body, no @Valid | Platform-wide |  | `connect/inbox/InboxController.java:86` |
| 322 | GET | /api/v1/connect/orgs/{orgId}/inbox/settings | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/inbox/InboxController.java:133` |
| 323 | PUT | /api/v1/connect/orgs/{orgId}/inbox/settings | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:136` |
| 324 | GET | /api/v1/connect/orgs/{orgId}/inbox/tags | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/inbox/InboxController.java:115` |
| 325 | POST | /api/v1/connect/orgs/{orgId}/inbox/tags | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:118` |
| 326 | DELETE | /api/v1/connect/orgs/{orgId}/inbox/tags/{id} | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | path/query only | Organization |  | `connect/inbox/InboxController.java:128` |
| 327 | PUT | /api/v1/connect/orgs/{orgId}/inbox/tags/{id} | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | body, no @Valid | Organization |  | `connect/inbox/InboxController.java:123` |
| 328 | GET | /api/v1/connect/orgs/{orgId}/inbox/team | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `connect/inbox/InboxController.java:91` |
| 329 | GET | /api/v1/connect/orgs/{orgId}/invitations | Bearer JWT (ROLE_USER) | Org: MEMBERS_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:89` |
| 330 | POST | /api/v1/connect/orgs/{orgId}/invitations | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `connect/web/ConnectController.java:90` |
| 331 | DELETE | /api/v1/connect/orgs/{orgId}/invitations/{id} | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:91` |
| 332 | GET | /api/v1/connect/orgs/{orgId}/members | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:88` |
| 333 | DELETE | /api/v1/connect/orgs/{orgId}/members/{userId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:93` |
| 334 | PATCH | /api/v1/connect/orgs/{orgId}/members/{userId} | Bearer JWT (ROLE_USER) | Org: MEMBERS_MANAGE | @Valid | Organization |  | `connect/web/ConnectController.java:92` |
| 335 | DELETE | /api/v1/connect/orgs/{orgId}/message-webhook | Bearer JWT (ROLE_USER) | Org: APIKEY_MANAGE | path/query only | Organization |  | `connect/messaging/BusinessMessagingController.java:41` |
| 336 | GET | /api/v1/connect/orgs/{orgId}/message-webhook | Bearer JWT (ROLE_USER) | Org: APIKEY_MANAGE | path/query only | Organization | yes | `connect/messaging/BusinessMessagingController.java:29` |
| 337 | PUT | /api/v1/connect/orgs/{orgId}/message-webhook | Bearer JWT (ROLE_USER) | Org: APIKEY_MANAGE | @Valid | Organization |  | `connect/messaging/BusinessMessagingController.java:34` |
| 338 | POST | /api/v1/connect/orgs/{orgId}/message-webhook/test | Bearer JWT (ROLE_USER) | Org: APIKEY_MANAGE | path/query only | Organization |  | `connect/messaging/BusinessMessagingController.java:47` |
| 339 | GET | /api/v1/connect/orgs/{orgId}/notifications | Bearer JWT (ROLE_USER) | Org: EXECUTION_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:158` |
| 340 | POST | /api/v1/connect/orgs/{orgId}/order-systems | Bearer JWT (ROLE_USER) | Org: EXECUTION_VIEW | @Valid | Organization |  | `connect/orders/OrderSystemsController.java:29` |
| 341 | PUT | /api/v1/connect/orgs/{orgId}/order-systems/{connectorId}/fields | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | @Valid | Organization |  | `connect/orders/OrderSystemsController.java:53` |
| 342 | POST | /api/v1/connect/orgs/{orgId}/order-systems/{connectorId}/test | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | @Valid | Organization | yes | `connect/orders/OrderSystemsController.java:35` |
| 343 | POST | /api/v1/connect/orgs/{orgId}/order-systems/{connectorId}/try-lookup | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | @Valid | Organization | yes | `connect/orders/OrderSystemsController.java:45` |
| 344 | GET | /api/v1/connect/orgs/{orgId}/requests | Bearer JWT (ROLE_USER) | Org: SERVICE_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:153` |
| 345 | GET | /api/v1/connect/orgs/{orgId}/services | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:147` |
| 346 | POST | /api/v1/connect/orgs/{orgId}/services | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/web/ConnectController.java:148` |
| 347 | GET | /api/v1/connect/orgs/{orgId}/services/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:149` |
| 348 | PUT | /api/v1/connect/orgs/{orgId}/services/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `connect/web/ConnectController.java:150` |
| 349 | POST | /api/v1/connect/orgs/{orgId}/services/{id}/activate | Bearer JWT (ROLE_USER) | Org: SERVICE_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:151` |
| 350 | POST | /api/v1/connect/orgs/{orgId}/services/{id}/deactivate | Bearer JWT (ROLE_USER) | Org: SERVICE_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:152` |
| 351 | GET | /api/v1/connect/orgs/{orgId}/tasks | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:156` |
| 352 | POST | /api/v1/connect/orgs/{orgId}/tasks/{id}/resolve | Bearer JWT (ROLE_USER) | Org: TASK_MANAGE | @Valid | Organization |  | `connect/web/ConnectController.java:157` |
| 353 | GET | /api/v1/connect/orgs/{orgId}/workflows | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:96` |
| 354 | POST | /api/v1/connect/orgs/{orgId}/workflows | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/web/ConnectController.java:97` |
| 355 | POST | /api/v1/connect/orgs/{orgId}/workflows/compose | Bearer JWT (ROLE_USER) | Org: WORKFLOW_EDIT | @Valid | Organization | yes | `connect/ai/WorkflowGeneratorController.java:40` |
| 356 | POST | /api/v1/connect/orgs/{orgId}/workflows/generate | Bearer JWT (ROLE_USER) | Org: WORKFLOW_EDIT | @Valid | Organization | yes | `connect/ai/WorkflowGeneratorController.java:28` |
| 357 | POST | /api/v1/connect/orgs/{orgId}/workflows/plan | Bearer JWT (ROLE_USER) | Org: WORKFLOW_EDIT | @Valid | Organization | yes | `connect/ai/WorkflowGeneratorController.java:34` |
| 358 | POST | /api/v1/connect/orgs/{orgId}/workflows/recipe | Bearer JWT (ROLE_USER) | Org: WORKFLOW_EDIT | @Valid | Organization | yes | `connect/ai/WorkflowGeneratorController.java:46` |
| 359 | DELETE | /api/v1/connect/orgs/{orgId}/workflows/{id} | Bearer JWT (ROLE_USER) | Org: WORKFLOW_PUBLISH | path/query only | Organization |  | `connect/web/ConnectController.java:106` |
| 360 | GET | /api/v1/connect/orgs/{orgId}/workflows/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:98` |
| 361 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/disable | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:103` |
| 362 | PUT | /api/v1/connect/orgs/{orgId}/workflows/{id}/draft | Bearer JWT (ROLE_USER) | Org: WORKFLOW_EDIT | @Valid | Organization |  | `connect/web/ConnectController.java:99` |
| 363 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/duplicate | Bearer JWT (ROLE_USER) | Org: WORKFLOW_EDIT | path/query only | Organization |  | `connect/web/ConnectController.java:105` |
| 364 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/enable | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | path/query only | Organization |  | `connect/web/ConnectController.java:104` |
| 365 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/publish | Bearer JWT (ROLE_USER) | Org: WORKFLOW_PUBLISH | @Valid | Organization |  | `connect/web/ConnectController.java:102` |
| 366 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/runs | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `connect/web/ConnectController.java:113` |
| 367 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/simulate | Bearer JWT (ROLE_USER) | Org: WORKFLOW_VIEW | @Valid | Organization |  | `connect/web/BusinessController.java:73` |
| 368 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/submit | Bearer JWT (ROLE_USER) | Org: WORKFLOW_EDIT | path/query only | Organization |  | `connect/web/ConnectController.java:101` |
| 369 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/test | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | @Valid | Organization | yes | `connect/web/ConnectController.java:114` |
| 370 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/validate | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:100` |
| 371 | GET | /api/v1/connect/orgs/{orgId}/workflows/{id}/versions | Bearer JWT (ROLE_USER) | Org: WORKFLOW_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:107` |
| 372 | GET | /api/v1/connect/orgs/{orgId}/workflows/{id}/versions/{versionId} | Bearer JWT (ROLE_USER) | Org: WORKFLOW_VIEW | path/query only | Organization |  | `connect/web/ConnectController.java:108` |
| 373 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/versions/{versionId}/restore | Bearer JWT (ROLE_USER) | Org: WORKFLOW_EDIT | path/query only | Organization |  | `connect/web/ConnectController.java:110` |
| 374 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/versions/{versionId}/rollback | Bearer JWT (ROLE_USER) | Org: WORKFLOW_PUBLISH | path/query only | Organization |  | `connect/web/ConnectController.java:109` |
| 375 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/webhook/reveal | Bearer JWT (ROLE_USER) | Org: WORKFLOW_PUBLISH | path/query only | Organization |  | `connect/web/ConnectController.java:111` |
| 376 | POST | /api/v1/connect/orgs/{orgId}/workflows/{id}/webhook/rotate | Bearer JWT (ROLE_USER) | Org: WORKFLOW_PUBLISH | path/query only | Organization |  | `connect/web/ConnectController.java:112` |
| 377 | GET | /api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:123` |
| 378 | POST | /api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan/confirm | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `connect/trust/TrustController.java:135` |
| 379 | POST | /api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan/orders | Bearer JWT (ROLE_USER) | Org: ORG_MANAGE | path/query only | Organization | yes | `connect/trust/TrustController.java:129` |
| 380 | GET | /api/v1/connect/pricing | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/pricing/PricingController.java:18` |
| 381 | GET | /api/v1/connect/public-services | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/web/ConnectController.java:170` |
| 382 | POST | /api/v1/connect/public-services/{id}/requests | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `connect/web/ConnectController.java:171` |
| 383 | POST | /api/v1/connect/register | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/industry/IndustryController.java:32` |
| 384 | GET | /api/v1/connect/workflow-generator | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/ai/WorkflowGeneratorController.java:24` |
| 385 | GET | /api/v1/contacts | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `contacts/ContactController.java:35` |
| 386 | POST | /api/v1/contacts | Bearer JWT (ROLE_USER) | Platform admin | @Valid | Platform-wide |  | `contacts/ContactController.java:42` |
| 387 | GET | /api/v1/contacts/blocks | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `contacts/ContactController.java:64` |
| 388 | DELETE | /api/v1/contacts/blocks/{userId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `contacts/ContactController.java:77` |
| 389 | PUT | /api/v1/contacts/blocks/{userId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `contacts/ContactController.java:71` |
| 390 | POST | /api/v1/contacts/discover | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `contacts/ContactController.java:30` |
| 391 | GET | /api/v1/contacts/profile/{userId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `contacts/ContactController.java:53` |
| 392 | DELETE | /api/v1/contacts/{userId} | Bearer JWT (ROLE_USER) | Super admin | path/query only | Platform-wide |  | `contacts/ContactController.java:47` |
| 393 | GET | /api/v1/contacts/{userId}/common-groups | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `contacts/ContactController.java:59` |
| 394 | GET | /api/v1/devices | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `identity/DeviceController.java:28` |
| 395 | PUT | /api/v1/devices/me/identity | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `identity/DeviceController.java:46` |
| 396 | PUT | /api/v1/devices/me/keys | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `identity/DeviceController.java:63` |
| 397 | POST | /api/v1/devices/me/keys/one-time | Bearer JWT (ROLE_USER) | Owner/member check | body, no @Valid | Caller / resource members |  | `identity/DeviceController.java:68` |
| 398 | DELETE | /api/v1/devices/me/push-token | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `identity/DeviceController.java:57` |
| 399 | PUT | /api/v1/devices/me/push-token | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `identity/DeviceController.java:51` |
| 400 | DELETE | /api/v1/devices/{deviceId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `identity/DeviceController.java:39` |
| 401 | PATCH | /api/v1/devices/{deviceId} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `identity/DeviceController.java:33` |
| 402 | POST | /api/v1/forwards | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `trace/TraceController.java:46` |
| 403 | GET | /api/v1/games/challenges | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/GameController.java:23` |
| 404 | POST | /api/v1/games/challenges | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `games/GameController.java:22` |
| 405 | GET | /api/v1/games/challenges/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/GameController.java:24` |
| 406 | POST | /api/v1/games/challenges/{id}/accept | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/GameController.java:25` |
| 407 | POST | /api/v1/games/challenges/{id}/decline | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/GameController.java:26` |
| 408 | POST | /api/v1/games/challenges/{id}/move | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `games/GameController.java:27` |
| 409 | GET | /api/v1/games/leaderboard | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `games/GameController.java:31` |
| 410 | GET | /api/v1/games/profile/{userId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/room/RoomController.java:42` |
| 411 | DELETE | /api/v1/games/queue | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/room/RoomController.java:39` |
| 412 | POST | /api/v1/games/queue | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `games/room/RoomController.java:38` |
| 413 | GET | /api/v1/games/ratings/me | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/GameController.java:29` |
| 414 | GET | /api/v1/games/ratings/{userId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/GameController.java:30` |
| 415 | GET | /api/v1/games/rivalry/{userId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/room/RoomController.java:41` |
| 416 | GET | /api/v1/games/rooms | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `games/room/RoomController.java:24` |
| 417 | POST | /api/v1/games/rooms | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `games/room/RoomController.java:22` |
| 418 | POST | /api/v1/games/rooms/solo | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `games/room/RoomController.java:23` |
| 419 | GET | /api/v1/games/rooms/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/room/RoomController.java:25` |
| 420 | POST | /api/v1/games/rooms/{id}/action | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `games/room/RoomController.java:34` |
| 421 | POST | /api/v1/games/rooms/{id}/color | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `games/room/RoomController.java:32` |
| 422 | POST | /api/v1/games/rooms/{id}/decline | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `games/room/RoomController.java:28` |
| 423 | POST | /api/v1/games/rooms/{id}/invite | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `games/room/RoomController.java:26` |
| 424 | POST | /api/v1/games/rooms/{id}/join | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `games/room/RoomController.java:27` |
| 425 | POST | /api/v1/games/rooms/{id}/leave | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `games/room/RoomController.java:29` |
| 426 | POST | /api/v1/games/rooms/{id}/ready | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `games/room/RoomController.java:30` |
| 427 | POST | /api/v1/games/rooms/{id}/rematch | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `games/room/RoomController.java:35` |
| 428 | POST | /api/v1/games/rooms/{id}/start | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `games/room/RoomController.java:33` |
| 429 | GET | /api/v1/gifs/search | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `gifs/GifController.java:17` |
| 430 | GET | /api/v1/gifs/stickers/search | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `gifs/GifController.java:28` |
| 431 | GET | /api/v1/gifs/stickers/trending | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `gifs/GifController.java:34` |
| 432 | GET | /api/v1/gifs/trending | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `gifs/GifController.java:23` |
| 433 | GET | /api/v1/group-calls/history | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/group/GroupCallController.java:25` |
| 434 | GET | /api/v1/group-calls/{callId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/group/GroupCallController.java:65` |
| 435 | POST | /api/v1/group-calls/{callId}/end | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `calls/group/GroupCallController.java:60` |
| 436 | POST | /api/v1/group-calls/{callId}/join | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `calls/group/GroupCallController.java:50` |
| 437 | POST | /api/v1/group-calls/{callId}/leave | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `calls/group/GroupCallController.java:55` |
| 438 | GET | /api/v1/groups | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:43` |
| 439 | POST | /api/v1/groups | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `groups/GroupController.java:38` |
| 440 | GET | /api/v1/groups/invites | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:49` |
| 441 | POST | /api/v1/groups/invites/{inviteId}/accept | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:55` |
| 442 | POST | /api/v1/groups/invites/{inviteId}/decline | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:103` |
| 443 | GET | /api/v1/groups/join/{token} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `groups/GroupController.java:60` |
| 444 | POST | /api/v1/groups/join/{token} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `groups/GroupController.java:65` |
| 445 | DELETE | /api/v1/groups/join/{token}/request | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:70` |
| 446 | DELETE | /api/v1/groups/{groupId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:119` |
| 447 | GET | /api/v1/groups/{groupId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:109` |
| 448 | PATCH | /api/v1/groups/{groupId} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `groups/GroupController.java:114` |
| 449 | DELETE | /api/v1/groups/{groupId}/avatar | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:176` |
| 450 | GET | /api/v1/groups/{groupId}/avatar | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:182` |
| 451 | PUT | /api/v1/groups/{groupId}/avatar | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `groups/GroupController.java:165` |
| 452 | GET | /api/v1/groups/{groupId}/call | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/group/GroupCallController.java:44` |
| 453 | POST | /api/v1/groups/{groupId}/call | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `calls/group/GroupCallController.java:38` |
| 454 | GET | /api/v1/groups/{groupId}/calls | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/group/GroupCallController.java:31` |
| 455 | GET | /api/v1/groups/{groupId}/invite-link | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `groups/GroupController.java:76` |
| 456 | POST | /api/v1/groups/{groupId}/invite-link/reset | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `groups/GroupController.java:81` |
| 457 | POST | /api/v1/groups/{groupId}/invites | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `groups/GroupController.java:141` |
| 458 | GET | /api/v1/groups/{groupId}/join-requests | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `groups/GroupController.java:86` |
| 459 | POST | /api/v1/groups/{groupId}/join-requests/{userId}/approve | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `groups/GroupController.java:91` |
| 460 | POST | /api/v1/groups/{groupId}/join-requests/{userId}/reject | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `groups/GroupController.java:97` |
| 461 | POST | /api/v1/groups/{groupId}/leave | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `groups/GroupController.java:146` |
| 462 | GET | /api/v1/groups/{groupId}/members | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `groups/GroupController.java:136` |
| 463 | DELETE | /api/v1/groups/{groupId}/members/{userId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `groups/GroupController.java:152` |
| 464 | PUT | /api/v1/groups/{groupId}/members/{userId}/role | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `groups/GroupController.java:158` |
| 465 | GET | /api/v1/groups/{groupId}/settings | Bearer JWT (ROLE_USER) | Org: TASK_VIEW | path/query only | Organization |  | `groups/GroupController.java:125` |
| 466 | PATCH | /api/v1/groups/{groupId}/settings | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `groups/GroupController.java:130` |
| 467 | GET | /api/v1/groups/{groupId}/voice-chat | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `calls/voicechat/GroupVoiceChatController.java:25` |
| 468 | POST | /api/v1/groups/{groupId}/voice-chat | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `calls/voicechat/GroupVoiceChatController.java:19` |
| 469 | DELETE | /api/v1/groups/{groupId}/voice-chat/me | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `calls/voicechat/GroupVoiceChatController.java:31` |
| 470 | POST | /api/v1/history-sync | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `messaging/historysync/HistorySyncController.java:30` |
| 471 | GET | /api/v1/history-sync/incoming | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `messaging/historysync/HistorySyncController.java:51` |
| 472 | DELETE | /api/v1/history-sync/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `messaging/historysync/HistorySyncController.java:62` |
| 473 | GET | /api/v1/history-sync/{id}/chunks/{idx} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `messaging/historysync/HistorySyncController.java:57` |
| 474 | PUT | /api/v1/history-sync/{id}/chunks/{idx} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `messaging/historysync/HistorySyncController.java:36` |
| 475 | POST | /api/v1/history-sync/{id}/complete | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `messaging/historysync/HistorySyncController.java:46` |
| 476 | POST | /api/v1/link/approve | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `identity/DeviceLinkController.java:34` |
| 477 | POST | /api/v1/link/claim | None (public sign-in step) | n/a | @Valid | Caller / resource members | yes | `identity/DeviceLinkController.java:41` |
| 478 | POST | /api/v1/link/start | None (public sign-in step) | n/a | path/query only | Caller / resource members | yes | `identity/DeviceLinkController.java:26` |
| 479 | GET | /api/v1/lists | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `lists/ListController.java:27` |
| 480 | POST | /api/v1/lists | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `lists/ListController.java:26` |
| 481 | DELETE | /api/v1/lists/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `lists/ListController.java:30` |
| 482 | GET | /api/v1/lists/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `lists/ListController.java:28` |
| 483 | PATCH | /api/v1/lists/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `lists/ListController.java:29` |
| 484 | POST | /api/v1/lists/{id}/items | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `lists/ListController.java:31` |
| 485 | DELETE | /api/v1/lists/{id}/items/{itemId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `lists/ListController.java:33` |
| 486 | PATCH | /api/v1/lists/{id}/items/{itemId} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `lists/ListController.java:32` |
| 487 | PUT | /api/v1/lists/{id}/shares | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `lists/ListController.java:34` |
| 488 | DELETE | /api/v1/lists/{id}/shares/{userId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `lists/ListController.java:35` |
| 489 | POST | /api/v1/me/login-location | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `trace/TraceController.java:28` |
| 490 | GET | /api/v1/me/logins | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `trace/TraceController.java:22` |
| 491 | GET | /api/v1/me/private-details | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `trace/TraceController.java:34` |
| 492 | PUT | /api/v1/me/private-details | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `trace/TraceController.java:40` |
| 493 | GET | /api/v1/memory/entries | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `memory/MemoryController.java:26` |
| 494 | POST | /api/v1/memory/entries | Bearer JWT (ROLE_USER) | Platform admin | @Valid | Platform-wide |  | `memory/MemoryController.java:27` |
| 495 | DELETE | /api/v1/memory/entries/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `memory/MemoryController.java:29` |
| 496 | PATCH | /api/v1/memory/entries/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `memory/MemoryController.java:28` |
| 497 | GET | /api/v1/memory/setting | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `memory/MemoryController.java:24` |
| 498 | PUT | /api/v1/memory/setting | Bearer JWT (ROLE_USER) | Org: CONNECTOR_MANAGE | body, no @Valid | Organization |  | `memory/MemoryController.java:25` |
| 499 | POST | /api/v1/messages/ack | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `messaging/MessagingController.java:63` |
| 500 | POST | /api/v1/messages/direct | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `messaging/MessagingController.java:43` |
| 501 | GET | /api/v1/messages/disappearing | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `messaging/MessagingController.java:26` |
| 502 | PUT | /api/v1/messages/disappearing | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `messaging/MessagingController.java:33` |
| 503 | POST | /api/v1/messages/group | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `messaging/MessagingController.java:50` |
| 504 | GET | /api/v1/messages/keys/{userId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `messaging/MessagingController.java:69` |
| 505 | GET | /api/v1/messages/scheduled | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `messaging/scheduled/ScheduledMessageController.java:31` |
| 506 | POST | /api/v1/messages/scheduled | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `messaging/scheduled/ScheduledMessageController.java:25` |
| 507 | DELETE | /api/v1/messages/scheduled/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `messaging/scheduled/ScheduledMessageController.java:37` |
| 508 | PATCH | /api/v1/messages/scheduled/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `messaging/scheduled/ScheduledMessageController.java:42` |
| 509 | POST | /api/v1/messages/scheduled/{id}/sent | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `messaging/scheduled/ScheduledMessageController.java:49` |
| 510 | GET | /api/v1/messages/sync | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `messaging/MessagingController.java:57` |
| 511 | GET | /api/v1/notifications/preferences | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `notifications/NotificationController.java:19` |
| 512 | PATCH | /api/v1/notifications/preferences | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `notifications/NotificationController.java:24` |
| 513 | GET | /api/v1/payments/capabilities | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `payments/PaymentController.java:30` |
| 514 | POST | /api/v1/payments/upi/parse | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members |  | `payments/PaymentController.java:25` |
| 515 | GET | /api/v1/presence/{userId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `presence/PresenceController.java:39` |
| 516 | GET | /api/v1/privacy/check | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `privacy/PrivacyController.java:64` |
| 517 | GET | /api/v1/privacy/policy | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `privacy/PrivacyController.java:25` |
| 518 | PATCH | /api/v1/privacy/policy | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `privacy/PrivacyController.java:30` |
| 519 | POST | /api/v1/privacy/policy/overrides | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `privacy/PrivacyController.java:53` |
| 520 | DELETE | /api/v1/privacy/policy/overrides/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `privacy/PrivacyController.java:58` |
| 521 | PUT | /api/v1/privacy/policy/people/{userId} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `privacy/PrivacyController.java:41` |
| 522 | DELETE | /api/v1/privacy/policy/people/{userId}/{channel} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `privacy/PrivacyController.java:47` |
| 523 | PUT | /api/v1/privacy/policy/schedule/{channel} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `privacy/PrivacyController.java:35` |
| 524 | GET | /api/v1/privacy/presence | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `presence/PresenceController.java:26` |
| 525 | PATCH | /api/v1/privacy/presence | Bearer JWT (ROLE_USER) | Owner/member check | body, no @Valid | Caller / resource members |  | `presence/PresenceController.java:29` |
| 526 | PUT | /api/v1/privacy/presence/except | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `presence/PresenceController.java:34` |
| 527 | POST | /api/v1/public/billing/razorpay/webhook | None (token/key/signature in request) | Org: APIKEY_MANAGE | body, no @Valid | Organization | yes | `connect/trust/TrustController.java:150` |
| 528 | POST | /api/v1/public/calls/{callId}/busy | None (token/key/signature in request) | Request token/HMAC/API key | @Valid | Caller / resource members | yes | `calls/PublicCallController.java:34` |
| 529 | POST | /api/v1/public/calls/{callId}/ringing | None (token/key/signature in request) | Request token/HMAC/API key | @Valid | Caller / resource members | yes | `calls/PublicCallController.java:28` |
| 530 | GET | /api/v1/public/catalog/images/{id} | None (token/key/signature in request) | n/a | path/query only | Caller / resource members |  | `connect/web/BusinessController.java:60` |
| 531 | GET | /api/v1/public/connect/alerts/{id} | None (token/key/signature in request) | Request token/HMAC/API key | path/query only | Caller / resource members |  | `connect/web/AlertController.java:52` |
| 532 | POST | /api/v1/public/connect/customer-links/codes | None (token/key/signature in request) | Request token/HMAC/API key | @Valid | Caller / resource members |  | `connect/web/AlertController.java:47` |
| 533 | POST | /api/v1/public/connect/hooks/{token} | None (token/key/signature in request) | Org: APIKEY_MANAGE | path/query only | Organization | yes | `connect/web/PublicConnectController.java:30` |
| 534 | POST | /api/v1/public/connect/messages | None (token/key/signature in request) | Request token/HMAC/API key | @Valid | Caller / resource members |  | `connect/messaging/BusinessMessagingController.java:21` |
| 535 | POST | /api/v1/public/connect/workflows/{id}/runs | None (token/key/signature in request) | Request token/HMAC/API key | body, no @Valid | Caller / resource members |  | `connect/web/PublicConnectController.java:24` |
| 536 | POST | /api/v1/public/deliveries/{deliveryId}/received | None (token/key/signature in request) | Request token/HMAC/API key | @Valid | Caller / resource members | yes | `messaging/PublicDeliveryController.java:35` |
| 537 | GET | /api/v1/reminders | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `lists/ListController.java:38` |
| 538 | POST | /api/v1/reminders | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `lists/ListController.java:37` |
| 539 | DELETE | /api/v1/reminders/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `lists/ListController.java:40` |
| 540 | PATCH | /api/v1/reminders/{id} | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members |  | `lists/ListController.java:39` |
| 541 | POST | /api/v1/reports | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `abuse/AbuseController.java:20` |
| 542 | GET | /api/v1/sip/alerts | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `sip/SipController.java:46` |
| 543 | POST | /api/v1/sip/alerts/{id}/seen | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `sip/SipController.java:52` |
| 544 | GET | /api/v1/sip/client-policy | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `sip/SipController.java:69` |
| 545 | GET | /api/v1/sip/consents | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `sip/SipController.java:57` |
| 546 | PUT | /api/v1/sip/consents | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `sip/SipController.java:64` |
| 547 | GET | /api/v1/sip/fingerprint-key | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `sip/SipController.java:75` |
| 548 | POST | /api/v1/sip/fingerprints/lookup | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `sip/SipController.java:83` |
| 549 | GET | /api/v1/sip/me | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `sip/SipController.java:40` |
| 550 | POST | /api/v1/sip/reports/{reportId}/evidence | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `sip/SipController.java:112` |
| 551 | GET | /api/v1/sip/sender-risk/{userId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `sip/SipController.java:103` |
| 552 | POST | /api/v1/sip/url-check | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `sip/SipController.java:97` |
| 553 | GET | /api/v1/sip/url-prefixes | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `sip/SipController.java:89` |
| 554 | POST | /api/v1/status | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `status/StatusController.java:23` |
| 555 | PUT | /api/v1/status/allow-share | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `status/StatusController.java:50` |
| 556 | GET | /api/v1/status/feed | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `status/StatusController.java:29` |
| 557 | GET | /api/v1/status/mine | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `status/StatusController.java:26` |
| 558 | DELETE | /api/v1/status/{statusId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `status/StatusController.java:55` |
| 559 | GET | /api/v1/status/{statusId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `status/StatusController.java:32` |
| 560 | DELETE | /api/v1/status/{statusId}/like | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `status/StatusController.java:39` |
| 561 | POST | /api/v1/status/{statusId}/like | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `status/StatusController.java:36` |
| 562 | POST | /api/v1/status/{statusId}/reshare | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `status/StatusController.java:43` |
| 563 | POST | /api/v1/transfers | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `transfer/TransferController.java:33` |
| 564 | GET | /api/v1/transfers/limits | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `transfer/TransferController.java:67` |
| 565 | GET | /api/v1/transfers/{id} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `transfer/TransferController.java:49` |
| 566 | POST | /api/v1/transfers/{id}/complete | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `transfer/TransferController.java:95` |
| 567 | GET | /api/v1/transfers/{id}/content | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `transfer/TransferController.java:54` |
| 568 | PUT | /api/v1/transfers/{id}/content | Bearer JWT (ROLE_USER) | Org: SERVICE_MANAGE | path/query only | Organization | yes | `transfer/TransferController.java:39` |
| 569 | GET | /api/v1/transfers/{id}/link | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `transfer/TransferController.java:90` |
| 570 | POST | /api/v1/transfers/{id}/parts | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `transfer/TransferController.java:73` |
| 571 | POST | /api/v1/transfers/{id}/parts/abort | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `transfer/TransferController.java:84` |
| 572 | POST | /api/v1/transfers/{id}/parts/complete | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `transfer/TransferController.java:78` |
| 573 | GET | /api/v1/users/by-username/{username} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `identity/UserController.java:104` |
| 574 | GET | /api/v1/users/me | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/UserController.java:83` |
| 575 | PATCH | /api/v1/users/me | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `identity/UserController.java:88` |
| 576 | DELETE | /api/v1/users/me/avatar | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/UserController.java:58` |
| 577 | PUT | /api/v1/users/me/avatar | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/UserController.java:45` |
| 578 | POST | /api/v1/users/me/change-number/request | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members | yes | `identity/UserController.java:109` |
| 579 | POST | /api/v1/users/me/change-number/verify | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | body, no @Valid | Caller / resource members | yes | `identity/UserController.java:114` |
| 580 | POST | /api/v1/users/me/delete | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/UserController.java:124` |
| 581 | GET | /api/v1/users/me/export | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/UserController.java:119` |
| 582 | PUT | /api/v1/users/me/username | Bearer JWT (ROLE_USER) | Owner/member check | body, no @Valid | Caller / resource members | yes | `identity/UserController.java:93` |
| 583 | GET | /api/v1/users/username-available | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members | yes | `identity/UserController.java:99` |
| 584 | GET | /api/v1/users/{id}/avatar | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `identity/UserController.java:65` |
| 585 | PUT | /api/v1/verification/requests/{requestId}/evidence | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `circles/verification/CommunityVerificationController.java:62` |
| 586 | DELETE | /api/v1/verification/requests/{requestId}/evidence/{evidenceId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:73` |
| 587 | GET | /api/v1/verification/requests/{requestId}/evidence/{evidenceId} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:78` |
| 588 | POST | /api/v1/verification/requests/{requestId}/respond | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:93` |
| 589 | POST | /api/v1/verification/requests/{requestId}/submit | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:90` |
| 590 | POST | /api/v1/verification/requests/{requestId}/withdraw | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:98` |
| 591 | GET | /api/v1/verification/roles | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `circles/verification/CommunityVerificationController.java:101` |
| 592 | POST | /api/v1/wave | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `transfer/ChatTransferController.java:51` |
| 593 | POST | /api/v1/wave/join | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `transfer/ChatTransferController.java:57` |
| 594 | DELETE | /api/v1/wave/{code} | Bearer JWT (ROLE_USER) | Owner/member check | path/query only | Caller / resource members |  | `transfer/ChatTransferController.java:62` |
| 595 | PUT | /evidence | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members | yes | `connect/trust/TrustController.java:66` |
| 596 | DELETE | /evidence/{evidenceId} | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:76` |
| 597 | POST | /internal/v1/platform-roles | Internal token (blocked at ALB) | Owner/member check | body, no @Valid | Caller / resource members |  | `ops/InternalController.java:38` |
| 598 | GET | /internal/v1/presence/{userId} | Internal token (blocked at ALB) | ROLE_INTERNAL | path/query only | Caller / resource members |  | `ops/InternalController.java:63` |
| 599 | GET | /internal/v1/reports | Internal token (blocked at ALB) | ROLE_INTERNAL | path/query only | Caller / resource members |  | `ops/InternalController.java:52` |
| 600 | POST | /internal/v1/reports/{id}/state | Internal token (blocked at ALB) | ROLE_INTERNAL | path/query only | Caller / resource members |  | `ops/InternalController.java:58` |
| 601 | POST | /internal/v1/users/{userId}/suspend | Internal token (blocked at ALB) | ROLE_INTERNAL | body, no @Valid | Caller / resource members |  | `ops/InternalController.java:46` |
| 602 | POST | /plan/confirm | Bearer JWT (ROLE_USER) | Owner/member check | @Valid | Caller / resource members | yes | `connect/trust/TrustController.java:115` |
| 603 | POST | /plan/orders | Bearer JWT (ROLE_USER) | Org: ORG_MANAGE | @Valid | Organization | yes | `connect/trust/TrustController.java:109` |
| 604 | POST | /respond | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members |  | `connect/trust/TrustController.java:87` |
| 605 | POST | /submit | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:81` |
| 606 | GET | /trust | Bearer JWT (ROLE_USER) | Platform admin | path/query only | Platform-wide |  | `connect/trust/TrustController.java:45` |
| 607 | POST | /verification/email | Bearer JWT (ROLE_USER) | Org: ORG_MANAGE | @Valid | Organization | yes | `connect/trust/TrustController.java:51` |
| 608 | POST | /verification/email/confirm | Bearer JWT (ROLE_USER) | Org: ORG_MANAGE | @Valid | Organization | yes | `connect/trust/TrustController.java:56` |
| 609 | POST | /verification/requests | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | @Valid | Caller / resource members | yes | `connect/trust/TrustController.java:61` |
| 610 | POST | /withdraw | Bearer JWT (ROLE_USER) | Self (acts on caller's own data) | path/query only | Caller / resource members |  | `connect/trust/TrustController.java:92` |
