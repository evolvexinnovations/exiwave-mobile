# ExiWave — Implementation Baseline (before ExiWave Connect)

_Recorded 2026-10-26 by Claude from direct inspection of the repositories and executed builds/tests._

## Repositories inspected

| Repo (local folder) | Role | State at inspection |
|---|---|---|
| `exiwave` (`main`, HEAD `6612e69`) | Java backend — source of truth, deploys to AWS on push to `main` | clean working tree |
| `exiwave-backend` (`master`, 1 commit) | older snapshot of the same backend (2026-10-14) | stale — not used |
| `exiwave-web` (no git) | Vite/React web client (E2EE chat companion) | builds |

## Architecture found

**Backend** — Java 21, Spring Boot 3.4.5, Maven, modular monolith `com.exiwave.*` (identity, contacts, privacy,
messaging, groups, circles, realtime, calls, notifications, status, transfer, assistant, lists, memory, backup,
games, wave, payments, ops). PostgreSQL 16 + Flyway (V1–V18), Redis 7 (rate limits, session-revocation cache,
presence), STOMP WebSocket, Spring Security (stateless JWT, `ROLE_USER` / `ROLE_INTERNAL`), Micrometer/Prometheus,
OpenAPI. Shared conventions: `ApiResponse {success,message,data}`, `ApiError {errorCode,...}`, `ApiException` with
a closed `ErrorCode` enum, `PageResponse`, `AuditService` (REQUIRES_NEW), `RateLimiter`, `IdempotencyFilter`.
Unit tests (surefire) + integration tests `*IT` (failsafe, `-Pit`, real Postgres/Redis or Testcontainers).
Deploy: GitHub Actions → ECR → ECS Fargate (`api.exiwave.org`), Flyway migrates on boot.

**Web** — React 18.3 + TypeScript 5.6 + Vite 5.4. No router, no UI library, no tests. Session from QR device
linking (`/link/*`), stored in `localStorage`; `lib/api.ts` REST client with refresh. Deploys to S3 + CloudFront.

## What already existed vs. the requested products

| Capability required by the brief | Existed? |
|---|---|
| Authentication, sessions, devices, account suspension | **Yes** (phone OTP, JWT, refresh rotation, revocation) |
| Audit trail | **Yes** (`audit_event`, user-scoped only) |
| Rate limiting, idempotency, error envelope, pagination | **Yes** |
| Organizations / tenancy | No |
| Platform admin roles, org roles, permissions | No (only `ROLE_USER` / `ROLE_INTERNAL`) |
| Workflows, versions, execution engine | No |
| Connectors / integrations / credentials | No |
| Services catalog, applications | No |
| API keys, webhooks | No |
| Admin Console / Connect UI | No (web app is a chat client) |

ExiWave was a privacy-first **messenger**; ExiWave Connect and the Admin Console are new bounded contexts.

## Baseline build & test results (executed in the session workspace: JDK 21, Maven 3.9, PostgreSQL 16, Redis 7)

| Command | Result |
|---|---|
| `mvn test` (exiwave) | **339 tests, 0 failures** |
| `mvn -Pit verify` (exiwave, local Postgres/Redis) | **339 unit + 16 IT, 0 failures** |
| `npm ci && npm run build` (exiwave-web) | **passes** (bundle 260 KB / 84.5 KB gzip) |

## Risks & priorities identified

1. **Push-to-deploy**: any push to `exiwave/main` deploys to production → changes delivered as a patch, never pushed.
2. **Scope**: two full products on top of a messenger codebase → reuse identity/audit/rate-limit/error infrastructure; no new infrastructure (DB-backed engine, no Kafka/queues).
3. **Security**: workflow execution must not run tenant code; outbound HTTP must be SSRF-safe; tenant isolation must be enforced in services.
4. **Web login model**: web is a linked companion device; the console needs its own sign-in (phone OTP, same identity) — single-device rule applies (one WEB session per account).
5. **External systems** (MeeSeva, SMS DLT, SMTP) are not available → adapters + clearly labelled sandbox.
