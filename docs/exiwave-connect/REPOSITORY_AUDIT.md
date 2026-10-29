# ExiWave Connect — Repository audit (Milestone 0)

_Audited 2026-10-29. Read-only: no application code was changed for this audit._

## 1. Repositories and source of truth

| Folder (C:\Users\gowth\IdeaProjects\…) | What it is | Version control | Verdict |
|---|---|---|---|
| `exiwave` | Spring Boot backend + Terraform (`infra/terraform`) + docs | git, `origin = github.com/evolvexinnovations/exiwave` | **Source of truth for the backend.** Branch `prod/www-and-connect` = `origin/main` (32c9c8f) + `ac0b8eb` (Connect + www hosting) + `39e1b2c` (website/app host split). Not merged to `main`. |
| `exiwave-backend` | Older copy of the same backend | git, single commit `cfecbae` (2026-10-14), no remote, many modified files | **Stale — not used.** Two weeks behind `exiwave`; no Connect module. Do not edit. |
| `exiwave-web` | React 18 + Vite web app (chat companion with QR linking, Connect / Admin Console) + static website `site/` | **no git** | Source of truth for web, but unversioned — a risk (§6). |
| `exiwave-mobile` | Expo SDK 57 / React Native 0.86 app | **no git** (`ExiWave-release.apk` and build logs in the folder) | Source of truth for mobile, but unversioned — a risk (§6). |

### Pre-existing uncommitted work (preserved, not touched)
`exiwave` has untracked patch files that are **not** on any branch, including two migrations:

| Patch | Files | Migration |
|---|---|---|
| `community-verification-backend.patch` | 20 | `V23__community_sectors_and_verification` |
| `community-work-email-backend.patch` | 16 | `V24__community_work_email_check` |
| `calls-quality-captions-backend.patch`, `group-settings-backend.patch`, `sms-dlt-backend.patch`, `exi-media-backend.patch` | — | already on `main` or no migration |

**Consequence:** new Connect migrations must start at **V25** so they cannot collide with V23/V24 when those land.
Also present: `infra/terraform/split.plan` (a saved plan from the user's machine — not reviewed here).

## 2. Stacks

| Area | Backend (`exiwave`) | Web (`exiwave-web`) | Mobile (`exiwave-mobile`) |
|---|---|---|---|
| Language / runtime | Java 21, Spring Boot 3.4.5, Maven | TypeScript, React 18, Vite 5 | TypeScript 6, React 19.2, RN 0.86, Expo 57, expo-router |
| Data | PostgreSQL 16 (Flyway V1–V22), Redis | — | expo-sqlite, AsyncStorage, SecureStore |
| Auth | phone OTP (SNS/DLT pending) + password + Firebase token; JWT access/refresh; per-device sessions | JWT from QR device link or OTP (console) | same JWT; device keys in SecureStore |
| Realtime | STOMP over WebSocket (`/ws`), Redis fan-out across instances | STOMP (`@stomp/stompjs`) | STOMP |
| Push | `PushOutbox` table + Expo push provider (FCM via Expo) | — | `expo-notifications` |
| State / data fetching | — | fetch wrapper `src/lib/api.ts` | zustand + @tanstack/react-query + axios |
| Flow editor | — | `@xyflow/react` 12.3.6 (Connect builder) | — |

## 3. Backend modules (`com.exiwave.*`)
`identity`, `privacy` (communication policy engine), `messaging` (opaque envelopes), `realtime`, `presence`,
`notifications` (+push), `groups`, `circles`, `contacts`, `status`, `transfer` (attachments ≤ 25 MiB),
`assistant` (@Exi), `lists`, `memory`, `backup`, `games`, `wave`, `calls`, `payments`, `abuse`, `ops`, `common`
(ApiResponse/ErrorCode envelope, audit, rate limit, security) and **`connect`** (54 files, added in `ac0b8eb`).

## 4. What already exists for ExiWave Connect (verified in code)

| Capability | Status | Where |
|---|---|---|
| Organizations, members, invitations, 4 org roles (ORG_ADMIN, BUILDER, OPERATOR, VIEWER) → 18 permissions, platform roles (SUPER_ADMIN, PLATFORM_ADMIN) | Implemented + tested | `connect/access`, `connect/org`, V22 |
| Tenant isolation: every org endpoint goes through `ConnectAccess.require(user, orgId, permission)`; non-members get 404 | Implemented + `ConnectIT` | `connect/access/ConnectAccess.java` |
| Visual builder (React Flow), node registry served by `GET /connect/node-types`, typed config fields | Implemented | `connect/workflow/NodeType.java`, web `src/console/builder` |
| Workflow lifecycle DRAFT → PENDING_APPROVAL → PUBLISHED → DISABLED/ARCHIVED, immutable `workflow_version`, restore old version, duplicate, validate | Implemented | `WorkflowService`, `WorkflowValidator` |
| Triggers: Manual, API (org API key), Webhook (HMAC-SHA256), Schedule, Form submission | Implemented | `NodeType`, `PublicConnectController` |
| Actions: Email (SMTP), SMS gateway, in-app notification, Call API, Update record, Review task, Support ticket; Logic: Condition, Validate, Transform (constrained `{{…}}` templates, no code execution) | Implemented | `engine/NodeHandlers.java`, `workflow/Conditions.java` |
| Execution engine: DB queue (`FOR UPDATE SKIP LOCKED`), per-node retries/backoff/timeouts, max node runs, execution timeout, idempotency key, retry/cancel, heartbeat | Implemented | `engine/*` |
| Connectors: HTTP_API, SMTP_EMAIL, SMS_GATEWAY, SANDBOX; auth NONE/API_KEY/BEARER/BASIC; secrets AES-GCM (`SecretCipher`), masked; SSRF guard (`OutboundHttp`); Test Connection; call log | Implemented | `connect/integration/*` |
| Service catalog (citizen services with forms) + service requests + my-requests + in-app inbox | Implemented (backend only — **mobile does not use it**) | `catalog/ServiceCatalogService`, `ConnectController` |
| Org API keys (hashed, rotate/revoke) | Implemented | `ops/ApiCredentialService` |
| Audit log per org and platform, CSV export of executions | Implemented | `common/audit`, `admin/AuditQueryService` |
| Admin Console (platform) | Implemented (web) | `connect/web/AdminController`, web `src/console/admin` |

## 5. Gaps against the new brief (what does **not** exist)

| # | Requirement | Finding |
|---|---|---|
| G1 | **Business identity** that users can message in the ExiWave app | Does not exist. Users are phone-hashed people (`app_user.phone_hash` NOT NULL UNIQUE). No account type, no org ↔ account mapping. Mobile has a `BUSINESS` *community sector* label only. |
| G2 | **Conversational runtime** (message received → workflow → reply in chat) | Does not exist. `messaging` stores opaque per-device ciphertext the server cannot read (ADR-0004, `MessagingService`). The engine runs executions to completion; there is no *wait for user input* state. |
| G3 | Conversation triggers/nodes (Greeting, Keyword, Menu selection; Welcome, Menu, Buttons, Product list/detail, User input, Confirmation, Handoff, Fallback, End) | Not in `NodeType`. |
| G4 | Product catalog (price, currency, image, external id, action type, URL, availability, localization) | Not present; `service_definition` is citizen-service shaped (form fields, category enum). |
| G5 | Webhook replay protection (timestamp window, event-id dedup inbox) | HMAC only; no timestamp check, no event inbox. |
| G6 | Alert rules, security/fraud alerts, delivery tracking, acknowledgement, suppression | Not present. |
| G7 | Roles from the brief (Owner, Designer, Publisher, Integration admin, Analyst, Support agent, Auditor) | 4 roles today; permission model supports adding roles without schema change beyond the enum. |
| G8 | Lifecycle PAUSED / RETIRED, explicit rollback endpoint, execution pinned to version for in-progress conversations | Partly: DISABLED≈PAUSED, ARCHIVED≈RETIRED, restore≈rollback; executions already store `workflow_version_id`. |
| G9 | Mobile: business chats, menu/button/product rendering, selection replies, business discovery, "business account" disclosure | Nothing in mobile. Precedent exists: rich `kind`s (location/contact/poll) + `vote` control in the E2EE message body (`core/crypto/envelope.ts`, `features/chat/richKinds.ts`). |
| G10 | Retail connector (product search/catalog), external checkout URL allow-list | Not present (generic Call API only). |
| G11 | Tenant quotas / per-org concurrency limits | Global engine limits only. |

## 6. Risks found during the audit
1. **Web and mobile are not under version control.** Every change there is unreviewable and unrecoverable. Recommendation: create GitHub repos (or folders in the monorepo) before Milestone 4.
2. `exiwave-mobile/package-lock.json` is **out of sync** with `package.json` (missing `expo-image-manipulator`, `expo-sensors`, `libphonenumber-js`); `npm ci` fails and the device `node_modules` lacks those packages (typecheck fails there with 6 errors). `npm install` fixes it.
3. Mobile `tsconfig.json` includes the `_to_delete/` folder (39 spurious type errors on the device).
4. `terraform.tfvars` still has `otp_test_numbers = "*"` + fixed dev code (anyone can sign in as anyone) — release blocker carried over from PROD_SETUP.md.
5. ADR-0004: "no end-to-end encryption claim is made by this repository", while the mobile client implements X3DH + NaCl secretbox without a ratchet. Business chats will need an honest, separate disclosure (see SECURITY_MODEL.md).
6. Stale `exiwave-backend` copy could be edited by mistake.

## 7. Baseline build and test results (executed 2026-10-29)

| Check | Command | Result |
|---|---|---|
| Backend unit tests (branch `prod/www-and-connect` code) | `mvn -q -B verify -Ddependency-check.skip=true` | **PASS** — 431 unit, 0 failures. *Correction:* this command skips integration tests (`skipITs=true` by default in `pom.xml`); the "32 integration" figure first written here came from stale reports of 2026-10-28 and has been withdrawn. |
| Backend unit + integration tests (`prod/www-and-connect` + the 5 pending patches: community-verification, exi-media, community-work-email, own-device-keys, read-receipts-after-save) | `mvn -B verify -DskipITs=false -Ddependency-check.skip=true` (local PostgreSQL 16 + Redis) | **PASS** — 451 unit, 41 integration, 0 failures |
| Web typecheck | `npm run typecheck` | **PASS** |
| Web tests | `npm test` (vitest) | **PASS** — 13 tests in 2 files |
| Mobile typecheck (clean install in the cloud workspace) | `npm install && npx tsc --noEmit` | **PASS** — 0 errors |
| Mobile typecheck (as-is on the laptop) | `tsc --noEmit` | **FAIL** — 6 errors from missing packages + 39 from `_to_delete/` (environment, not code) |
| Mobile tests | `npm test` (tsx scripts) | **PASS** — 16 suites, 171 checks + 6 E2EE + 7 Ludo + 11 emoji groups |
| Mobile build (APK) | — | **NOT RUN** (needs the Android toolchain on the laptop) |
| Terraform validate | — | **NOT RUN** here (registry blocked); HCL syntax checked |
