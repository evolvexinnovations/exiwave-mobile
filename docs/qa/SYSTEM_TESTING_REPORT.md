# System testing report

**Date:** 9 November 2026

**Scope:**
- the ExiWave messenger (web app, backend, mobile logic);
- ExiWave Connect (business console and APIs).

**Code tested:** backend branch `prod/www-and-connect` plus the fixes in this pass (migrations up to V54); exiwave-web; exiwave-mobile.

## 1. How the testing was done

**Local stack (where all write tests ran):**
- the backend jar built from the working tree;
- PostgreSQL 16 and Redis 7;
- a Razorpay stub (no real payments);
- the console production build;
- the messenger web app (Vite).

Playwright Chromium drove it with several independent accounts: up to 3 people for messaging, 150 for load.

**Production (read-only):**
- www.exiwave.org / api.exiwave.org, signed in as the owner, using the TEST org.
- Only GETs. One empty POST was refused (405) by the old backend.
- No data changed, no messages sent, no calls placed.

**Safety rules followed:**
- No production database changes and no deploys.
- No real e-mail, SMS or push.
- No credentials changed.
- No secrets in this report.
- One action was refused by the environment and not worked around: running a downloaded LiveKit server binary.

## 2. Architecture discovered (summary)

| Part | Technology | Notes |
|---|---|---|
| Backend | Java 21, Spring Boot, JPA + JdbcTemplate, Flyway (V1–V54), Redis (rate limits, presence, pub/sub), STOMP websockets | 462 HTTP endpoints. Modules: identity, messaging, groups, circles (communities), channels, calls (LiveKit / P2P), status, notifications, privacy, Connect (workflows, business accounts, trust, pricing, catalog, conversations, messaging API) |
| Messenger web | React + Vite, E2E crypto (X3DH-style sealing with tweetnacl), IndexedDB / localStorage | Linked by QR to a phone. Web 1:1 calls need LiveKit |
| Console | React, React Flow builder, separate build (`--mode console`) on www.exiwave.org/console | Strict CSP |
| Mobile | Expo / React Native | Logic tests only in this environment |
| Infra | AWS ECS Fargate + RDS (Terraform) | DB pool 10 per task |

## 3. Testing statistics

| Measure | Count |
|---|---|
| Backend unit tests run / passed | 666 / 666 |
| Backend integration tests run / passed | 122 / 122 (121 in the full run + new ConcurrencyIT) |
| Web unit tests run / passed | 351 / 351 |
| Mobile logic checks | all suites pass (≥463 checks) |
| Browser end-to-end steps | 240 run: 235 PASS, 5 BLOCKED (web calls without LiveKit) |
| Accessibility checks (axe) | 90 page/width combinations, 0 violations after fixes |
| Load scenarios | 7 scenarios, up to 150 simultaneous users |
| Mutation testing | 638 mutants on the messaging core and new code; test strength 93–100 % on covered code |
| Endpoints in the authorization matrix | every handler mapping (signed out, other org, owner, admin-only) |
| Defects found and fixed | 15 (2 critical, 5 high, 4 medium, 4 low) |
| Implementation gaps filled | 2 |
| Open defects (in the fixed code) | 0 known |

## 4. Results by area

FEATURE_COVERAGE_MATRIX.md has the full table. In short:

- **Authentication:** PASS. Concurrent sign-in was FIXED (QA-02). The OTP cooldown and the per-IP limits work.
- **1:1 messaging (web):** 28/28 browser steps PASS. Concurrent sending was FIXED (QA-01).
- **Groups:** ITs PASS. Backend permissions enforced. Concurrent creation was FIXED (QA-03).
- **Communities:** ITs PASS. Admin-only announcements are enforced. All active members see the member list, by design.
- **Calls:** phone-to-web ringing and cancel PASS. Web-to-web calls are BLOCKED here (LiveKit). Call quality and live captions are NOT VERIFIED (need real devices).
- **Notifications:** PASS at the server level. Real phone delivery is NOT VERIFIED.
- **Media:** business photos PASS. E2E attachments in the messenger are NOT VERIFIED in a browser this pass.
- **Connect console:** all browser flows PASS after fixes. Accessibility, authorization and validation were FIXED.
- **Business Messaging API:** PASS after FIXED (QA-04). Console screen and mobile opt-in menu ADDED.
- **Security:** SECURITY_TEST_REPORT.md.
- **Performance:** PERFORMANCE_TEST_REPORT.md.

## 5. Most important finding

**The DB connection pool deadlocked under concurrent load.** About 10 or more simultaneous messages, sign-ins or group changes made most requests fail with HTTP 500 after 5 s. In production (pool 10 per task) a busy moment would look like an outage.

**Root cause:** nested `REQUIRES_NEW` transactions: the audit writes and three after-commit listeners. Each request needed two connections at once.

**Fix and proof:** all four are fixed. Load tests went from 20–46 % success to 100 %. `ConcurrencyIT` keeps it fixed: it fails on the old code and passes on the new.

## 6. Deliverables

`docs/qa/`:
- SYSTEM_TESTING_REPORT.md
- FEATURE_COVERAGE_MATRIX.md
- BUGS_IDENTIFIED_AND_FIXED.md
- SECURITY_TEST_REPORT.md
- PERFORMANCE_TEST_REPORT.md
- REGRESSION_TEST_REPORT.md
- RELEASE_READINESS_REPORT.md
