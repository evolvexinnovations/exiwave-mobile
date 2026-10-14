# Security review

## Boundaries
* **Authentication**: phone OTP (hashed with pepper, 5 attempts, 5 min, 30 s resend cooldown, per-number and
  per-IP limits). Access token = HS256 JWT (1 h) with user/device/session ids; every request also checks
  revocation (Redis 45 s cache → DB; fail closed). Refresh token = 32 random bytes, stored SHA-256,
  single-use rotation within a family; reuse outside a 60 s retry grace revokes the family. Max 10 live
  sessions per account.
* **Device binding**: every action carries the device id from the token. Push tokens and key bundles can
  only be set for the calling device; revoking a device kills its sessions, queue rows, pushes and keys.
* **Authorization**: object-level checks in every service (owner/member/participant). Communication
  authorization is centralised in `CommunicationAuthorizationService` and applied on REST, STOMP,
  group fan-out, transfers, invites, sharing, key fetch and @exi. Group roles cannot change anyone's
  account-level permissions. Internal API: separate shared secret + ALB rule that 404s `/internal/*` publicly.
* **Input**: Bean Validation on every DTO, bounded sizes everywhere (envelope 64 KiB, transfer 25 MiB,
  WebSocket frame 128 KiB, header 16 KiB, form 1 MiB), content-type allow-list, filename sanitisation,
  base64 validation, enum-restricted strings, pagination caps.
* **Replay / duplicates**: client ids (messages, list items, reminders), refresh rotation, assistant
  confirmations (single use, 2 min), `Idempotency-Key` cache.
* **Secrets**: all from environment → Secrets Manager; startup refuses missing/short JWT secret or pepper,
  dev OTP code on prod, dev secrets on prod. Nothing is logged: tokens, codes, numbers, content.
* **Transport**: TLS at the ALB (TLS 1.2/1.3 policy); HSTS header; Redis/RDS in private subnets with
  TLS to ElastiCache and `sslmode=require` to RDS.
* **CORS**: explicit origin allow-list, no credentials, bounded headers. **CSRF**: not applicable
  (no cookies, bearer tokens only). **WebSocket origin**: validated against the same allow-list.
* **Enumeration**: OTP request/verify responses do not reveal account existence; discovery is
  rate-limited and digests are never stored; public profile exposes id/displayName/about only.
* **Audit**: sign-in, device revocation, policy changes, blocks, group admin actions, reports,
  suspension, deletion, export — ids and outcomes only.
* **Dependencies**: OWASP dependency-check in CI (fails on CVSS ≥ 7 once network access to the NVD is
  configured); Trivy image scan.
* **IAM**: execution role = ECR pull + logs + listed secrets; task role = empty.

## Threats considered and residual risks
| Threat | Control | Residual |
|---|---|---|
| credential stuffing / OTP brute force | per-number & per-IP windows, attempt cap, cooldown | SMS pumping cost attacks need provider-level velocity rules once a real SMS adapter exists |
| stolen refresh token | rotation + reuse detection, device binding | a token stolen *and* used before the legitimate device refreshes gets up to one rotation; sessions list lets the user revoke |
| modified client bypassing policy | all decisions server-side; WS and REST share the evaluator | — |
| key-bundle harvesting | fetch is policy-checked and rate-limited | metadata of "who has devices" is visible to anyone allowed to message you |
| phone-number brute force via discovery | 20 calls/h, 5000 digests/day per user, pepper on server | a determined attacker with many accounts still learns membership slowly; add per-account reputation |
| abusive group adds | invitation only; inviter must be allowed to message invitee | — |
| XSS/HTML injection | API is JSON only; no templates | client must still escape |
| SSRF | no user-supplied URLs are fetched | — |
| slow-loris / large bodies | Tomcat timeouts, size caps, ALB | configure WAF rate rules |
| Redis outage → bypass | rate limits fall back locally (looser), policy reads DB, revocation reads DB | limits are per-instance during an outage |
| DB outage | all authorization denies; nothing is acknowledged | availability, not confidentiality |
| TURN credential leak | 6 h HMAC credentials bound to user id | relay abuse for ≤ 6 h; rotate secret |
| insider access to DB | content is ciphertext; metadata (who talks to whom, when) is visible | metadata minimisation is the next step (shorter call-log retention, aggregated audit) |

## Not implemented / open
* Second recovery factor (e.g. recovery code) — number re-verification is the only recovery path.
* WAF rules and ALB rate limiting (infrastructure follow-up).
* Automated enforcement on abuse thresholds (metric only; human review).
* The client-side cryptographic protocol and therefore any end-to-end encryption claim.
