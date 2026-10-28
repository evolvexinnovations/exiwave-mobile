# ExiWave Backend

Privacy-first communication platform backend for the ExiWave Android-first client.
**Java 21 · Spring Boot 3.4 · PostgreSQL 16 · Redis 7 · STOMP over WebSocket · ECS/Fargate.**

> "Your Conversations. Your Data. Your Rules." — the server is a *transport and coordination*
> provider. It never stores readable message bodies, media, call content or backups.

## What is here

| Package (`com.exiwave.*`) | Domain | Status |
|---|---|---|
| `common` | API envelope, error vocabulary, security (JWT + revocation), rate limiting, audit, idempotency | implemented |
| `identity` | phone + OTP sign-in, devices, rotating refresh sessions, key bundles, account lifecycle, export/deletion | implemented |
| `contacts` | hashed-number discovery, contacts, blocks | implemented |
| `privacy` | communication policy engine (base policy, allow/deny rules, schedules, quiet hours, DND, overrides, versioning, cache) | implemented |
| `messaging` | opaque envelopes, per-device bounded delivery queue, acks/receipts, idempotency, expiry | implemented |
| `groups` | invitation-based groups, roles, settings, events | implemented |
| `circles` | Real-Life Circles with members/moderation and shared updates/tasks/events | implemented (coordination items only) |
| `realtime` | STOMP `/ws`, CONNECT auth, presence, cross-instance routing via Redis, quotas, backpressure | implemented |
| `calls` | signalling state machine, opaque SDP/ICE relay, timeouts, TURN credentials, call log | implemented |
| `notifications` | push outbox, Expo adapter, preferences, dedupe, retries, token invalidation | implemented (Expo adapter unverified against live service) |
| `status` | ephemeral, audience-restricted status posts | implemented |
| `transfer` | bounded temporary attachment relay | implemented (DB-backed blobs; S3 port documented) |
| `assistant` | @exi: intent → authz → plan → confirm → execute; rules parser + OpenAI-compatible adapter | implemented |
| `lists` | shopping lists (sharing, idempotent items) and reminders | implemented |
| `memory` | opt-in personal memory | implemented |
| `backup` | manifests of client-encrypted backups, restore validation | implemented (no content) |
| `connect` | **ExiWave Connect + Admin Console**: organizations, RBAC, workflows (versioned), DB-backed execution engine, connectors, services catalog, API keys, webhooks, analytics — see `docs/exiwave/` | implemented |
| `abuse`, `payments`, `ops` | reports, UPI QR validation (handoff only), retention jobs, internal API | implemented |

See `docs/` for architecture, API contracts, privacy & retention, messaging semantics, calls, security, deployment and capacity.
`FINAL_REPORT.md` records exactly what was verified and what was not.

## Run locally

```bash
docker compose up -d postgres redis
cp .env.example .env
SPRING_PROFILES_ACTIVE=dev ./mvnw spring-boot:run
# Swagger UI: http://localhost:8080/swagger-ui   OpenAPI: /api-docs
# dev profile accepts OTP code 123456 for every number
```

## Test

```bash
./mvnw test                  # unit tests (no infrastructure)
./mvnw -Pit verify           # + integration tests (Testcontainers: Docker) or set EXIWAVE_TEST_DB_URL / EXIWAVE_TEST_REDIS_HOST
```

## Mobile client contract (summary)

* Base URL `/api/v1`, envelope `{ success, message, data }`, errors `{ success:false, errorCode, message, reference, details? }`.
* `Authorization: Bearer <jwt>` on every call; refresh with `POST /api/v1/auth/refresh` + `X-Refresh-Token` (rotating, single-use).
* STOMP at `/ws`; CONNECT header `Authorization: Bearer …`; subscribe `/user/queue/events`; publish `/app/presence/ping`, `/app/messages/ack`, `/app/calls/{id}/signal`.
* Push: Expo push tokens via `PUT /api/v1/devices/me/push-token`; payload `data.type` ∈ `message.new | call.incoming | call.cancelled | call.missed | group.invite | group.event | status.new | circle.invite | reminder.due | security.event`.
