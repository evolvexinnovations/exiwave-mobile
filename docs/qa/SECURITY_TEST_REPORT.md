# Security test report

QA pass of 9 November 2026. Only tests that were run are listed.
- **No production data was changed.** Live checks were read-only GETs, plus one empty POST that the old backend refused with 405.
- **No secrets appear in this report.** The local stack used test-only keys.

## 1. Authorization (backend-enforced, not only hidden in the UI)

| Test | How | Result |
|---|---|---|
| Every `/api/v1` endpoint signed out | `AuthorizationMatrixIT`: enumerates every handler mapping. Only `/public`, `/auth` and `/link` may answer anonymously; every other endpoint must answer 401 or 403 | PASS |
| Every org-scoped endpoint, called by a member of another org | Same IT. Must be 4xx; never 2xx and never 5xx | FIXED (QA-05: one endpoint answered 500), now PASS |
| Every org-scoped endpoint, called by the owner | Same IT. Must never be 5xx | PASS |
| Platform-admin endpoints, called by an ordinary user | Same IT. Must be 4xx | FIXED (QA-06: `/admin/pricing` answered 200), now PASS |
| Org roles (admin / auditor / support…) | BusinessCatalogIT (auditor reads audit, support gets 403), ConnectIT | PASS |
| Tenant isolation of workflows, connectors, executions, audit, members, API keys | ConnectIT, ConnectTenantIsolationIT | PASS |
| Business Messaging API: another org's key for my business | BusinessMessagingIT → 404 (doesn't confirm the business exists) | PASS |
| Order-system connectors: SSRF / private networks, secrets never returned | OrderSystemsSecurityIT, OrderSystemsAccessIT | PASS |
| Group admin settings | GroupSettingsIT: a member changing settings gets 403; ADMINS_ONLY send gets 403 | PASS |
| Community announcements: only admins post; membership comes from the community | Round67IT | PASS |
| Community member list | Non-members are refused (`requireActive`). Active members see the list, by design (E2E needs everyone's device keys) | PASS for the configured model. Product decision in RELEASE_READINESS_REPORT |

## 2. Authentication and abuse controls

| Test | Result |
|---|---|
| OTP resend cooldown: a second request for one number within 30 s → "Please wait N seconds" | PASS (observed while running the E2E tests) |
| Wrong or expired OTP refused | PASS (AuthFlowIT, manual curl) |
| Per-IP OTP limits (shared Redis) | PASS (AuthFlowIT; the harness spreads IPs to stay inside them) |
| Expired access token → 401 → refresh → 200 | PASS (live) |
| Two-step PIN | PASS (TwoStepVerificationIT) |
| Business Messaging API limits: 20 per customer per day, 10,000 per org per day | PASS: the 21st message got 429 (perf-messaging) |
| Idempotency-Key format checked, and replay-safe under concurrency | FIXED (QA-04): 5 parallel calls → 1 message |

## 3. Privacy and data protection

| Test | Result |
|---|---|
| Opt-in is enforced by ExiWave, not by the customer's privacy setting | PASS (BusinessMessagingIT: a customer whose privacy allows "everyone" still gets NOT_ALLOWED until they opt in) |
| Not on ExiWave and not opted in give the same answer (NOT_ALLOWED), so nobody can learn who uses ExiWave | PASS |
| STOP UPDATES wins over earlier opt-ins | PASS |
| Messaging API stores no message text (`connect_api_message` has no body column; the text is E2E-encrypted to the customer's devices) | PASS (schema V54 + IT) |
| Webhooks signed with `X-ExiWave-Signature: sha256=HMAC(secret, ts + "." + body)`; secret shown once and stored encrypted | PASS (BusinessMessagingIT checks the signature on a local receiver) |
| Webhook URL validated against private and loopback networks (OutboundHttp) | PASS (OrderSystemsSecurityIT covers the shared guard) |
| E2E messages: server stores ciphertext per device only | PASS (MessageDeliveryTest, e2e-wweb uses real X3DH sealing) |
| Audit rows: ids and coarse metadata only, column-trimmed | PASS (AuditService; written on the new AuditWriter) |
| Erasure of chat photos and customer data | PASS (ConnectHousekeeping via ShopAndAskIT) |

## 4. Browser security

| Test | Result |
|---|---|
| Console Content-Security-Policy blocks inline scripts | PASS: axe injection was refused with "violates the following Content Security Policy directive 'script-src 'self' https://checkout.razorpay.com'". The scanner needed `bypassCSP` |
| CORS: the browser can't send `X-ExiWave-Key` to the API from another origin | PASS (live) |
| Sessions in localStorage | Known trade-off of the web app (documented in lib/keystore.ts). Not changed |

## 5. Dependencies (`npm audit --omit=dev`)

| Package set | Before | After | Notes |
|---|---|---|---|
| exiwave-web | 3 high (react-router open-redirect / XSS advisories) | 0 high, 2 moderate | Upgraded `react-router-dom` 6.28.0 → 6.30.6 (non-breaking). The remaining 2 moderate need v7 (breaking), so they're left for a planned upgrade |
| exiwave-mobile | 13 high, 9 moderate, 1 low | unchanged | All transitive through Expo / Firebase / react-native-firebase (`@expo/cli`, `node-forge`, `follow-redirects`…). Fixing them needs an Expo SDK upgrade and a native rebuild, so it isn't done in a QA pass. Recommendation in the release report |
| Backend (OWASP dependency-check) | not run | — | The plugin needs to download the NVD database, which isn't reachable from this environment. NOT VERIFIED |

## 6. Not tested (and why)

- **Penetration test against production.** Not allowed: the rules forbid changing or attacking production.
- **Real SMS / e-mail / push delivery.** Not allowed (no real messages to real users).
- **Hardware-backed key storage on phones.** Needs devices.
