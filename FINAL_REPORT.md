# ExiWave Backend — Implementation Report

Date: 2026-10-14 · Repository: `exiwave-backend` (new, sibling of `exiwave-mobile`)

## A. Executive summary

The ExiTracker mobile repository contains **no backend** (it is an Expo client for a separate, HR-oriented
ExiTracker service), and the product decision was to build the ExiWave backend from scratch. This
repository is that backend: a Java 21 / Spring Boot 3.4 modular monolith with PostgreSQL 16, Redis 7,
STOMP over WebSocket, an ECS/Fargate deployment skeleton and a GitHub Actions pipeline.

Implemented (code + tests written): identity (phone + OTP, devices, rotating sessions, revocation,
suspension, deletion with grace, export), contacts (hashed discovery, blocks), the communication policy
engine (base policies, per-person allow/deny with bypasses, weekly schedules with IANA zones and
overnight windows, quiet hours, DND, temporary overrides, versioning, cache + invalidation), messaging
transport (opaque envelopes, per-device bounded expiring queue, acks, receipts, idempotency, group
fan-out that respects blocks, key-bundle registry), realtime (authenticated STOMP, presence, Redis
cross-instance routing, quotas, backpressure, graceful drain), call signalling (state machine,
timeouts, opaque SDP/ICE relay, TURN credentials, busy handling, push coordination), notifications
(outbox, Expo adapter, preferences, dedupe, bounded retries, token invalidation), groups, circles,
status, temporary transfer relay, @exi assistant (intent → authorization → confirmation → execution),
shopping lists, reminders, opt-in memory, backup manifests, abuse reports, UPI QR validation, retention
jobs, internal operator API, structured logs/metrics/tracing hooks, Docker image, compose, CI, Terraform.

**Verification status: compiled, unit + integration tests executed and passing (27 + 16), application
booted and exercised live over HTTP and STOMP.** Maven Central was initially blocked by the egress
policy; after it was allow-listed the build ran here against a real PostgreSQL 16 and Redis 7.
Fixes made during verification are listed in section L. Still not exercised: the Docker image build
(no Docker daemon here), GitHub Actions, Terraform apply, and every external provider (SMS, Expo push,
TURN, AI).

## B. Architecture inventory (as built)

* Java 21, Spring Boot 3.4.5 (Web MVC, Security, Data JPA/Hibernate 6, Validation, WebSocket/STOMP,
  Data Redis/Lettuce, Actuator), Flyway, PostgreSQL driver, jjwt 0.12, libphonenumber, springdoc-openapi,
  Micrometer (Prometheus registry, OTel tracing bridge + OTLP exporter).
* One deployable; packages per domain under `com.exiwave`; cross-domain access only through interfaces
  (`RelationshipQuery`, `GroupMembershipQuery`, `TokenRevocationCheck`) and after-commit application
  events; deletion/export plug-ins per domain.
* Data: PostgreSQL authoritative (33 tables, 1 sequence; Flyway `V1__baseline.sql`); Redis for
  revocation cache, policy snapshot cache, presence, rate-limit windows, realtime pub/sub.
* No Kafka (ADR-0003), no Kubernetes, no second language.
* Deployment: multi-stage Dockerfile (layered jar, non-root), docker-compose for local,
  GitHub Actions `ci.yml` (unit → integration with real Postgres/Redis services → OWASP → image build →
  Trivy → Terraform validate) and manual, environment-gated `deploy.yml` (ECR push → one-off migration
  task → rolling ECS update with circuit breaker → readiness verification), Terraform for ECR, Secrets
  Manager, RDS (Multi-AZ, encrypted, managed password), ElastiCache (Multi-AZ, TLS), ALB (TLS 1.3 policy,
  `/internal/*` blocked), ECS cluster/service/task definitions, autoscaling, alarms, budget.

## C. Feature status

| Capability | Status |
|---|---|
| Accounts & identity (phone+OTP) | Implemented, **verified** (AuthFlowIT) |
| Device registration/revocation, sessions list | Implemented, **verified** (AuthFlowIT) |
| 1:1 and group messaging transport, delivery states, retries/idempotency, multi-device, offline queue, expiry | Implemented, **verified** (PrivacyMessagingIT + live STOMP run) |
| Text/voice/image/video/document attachments | Transport implemented (envelope ≤64 KiB; relay ≤25 MiB); client encryption/format out of scope |
| Voice/video calls, screen share signalling, TURN | Implemented, **verified** (CallAndAssistantIT: lifecycle, authz, DND, ICE config); TURN server itself not provisioned |
| Status updates | Implemented; compiles and schema-validated, no behavioural test yet |
| Contact discovery/management, blocks | Implemented, **verified** (discovery match + rate limit, blocks) |
| Privacy & time-based permissions, quiet hours, DND, exceptions, policy versioning, cross-device propagation | Implemented, **verified** (14 evaluator unit tests + IT for propagation/optimistic concurrency) |
| Real-Life Circles | Implemented (members, moderation, updates/tasks/events); shared memories/photos not included |
| Media discovery (YouTube/Spotify) | Handoff links only (official app/site); no API integration (no credentials; policy review pending) |
| @exi assistant: calling, lists, reminders, memory | Implemented, **verified** with the rules parser (IT); OpenAI-compatible adapter present, disabled by default, unverified |
| Shopping lists & reminders | Implemented (server-side by ADR-0005) |
| Optional memory | Implemented, opt-in, deletable, exportable |
| Notifications (Expo) | Implemented; outbox/dedupe logic compiles and runs (dispatcher runs with provider `none` in tests); Expo HTTP adapter not exercised against the live service |
| Encrypted backup/restore coordination | Manifests + restore validation implemented; backup format v1 defined only by version number — client defines the format |
| Account/device recovery | Re-verification of the phone number only; no secondary factor |
| Data export & deletion | Implemented, **verified** (export contents, deletion request, grace cancellation) |
| Monitoring & abuse prevention | Metrics, alerts doc, audit, rate limits, reports; no automated enforcement |
| UPI scan & pay | QR validation for external handoff only; no payment state |
| Razorpay merchant payments | Not included (blocked: account approval, product scope) |
| SMS provider | **Blocked**: no provider credentials; `none`/`log-metadata` adapters only — production sign-in is non-functional until an adapter (SNS/Twilio/MSG91) is added behind `SmsProvider` |
| AWS deployment | Terraform written, **not applied**; GitHub Actions written, **not run** |
| End-to-end encryption | **Not claimed**. Server never reads content and offers per-device key bundles; the client protocol is not in this repo |

## D. Files changed (new repository)

* `pom.xml`, `Dockerfile`, `docker-compose.yml`, `mvnw`/`mvnw.cmd`, `.github/workflows/{ci,deploy}.yml`, `infra/terraform/*`
* `src/main/resources/application*.yml`, `db/migration/V1__baseline.sql`
* `src/main/java/com/exiwave/common/**` (api, error, web, security, ratelimit, config, crypto, audit, events, lifecycle, idempotency)
* `identity/**`, `contacts/**`, `privacy/**`, `messaging/**`, `groups/**`, `circles/**`, `realtime/**`, `calls/**`,
  `notifications/**`, `status/**`, `transfer/**`, `assistant/**`, `lists/**`, `memory/**`, `backup/**`, `abuse/**`,
  `payments/**`, `ops/**`
* `src/test/java/com/exiwave/**` (7 unit test classes, 3 integration test classes + base)
* `docs/` (ARCHITECTURE, API, PRIVACY_AND_RETENTION, MESSAGING_AND_DELIVERY, CALLS_AND_REALTIME, SECURITY,
  DEPLOYMENT, CAPACITY, OPERATIONS, adr/0001–0005), `README.md`, this report.

## E. Database changes

Single baseline migration `V1__baseline.sql`: 33 tables with primary keys, foreign keys to `app_user`,
unique constraints (phone hash, refresh-token hash, (sender, client_message_id), (envelope, device),
(owner, contact), (blocker, blocked), (user, subject, channel) rules, pending group invite partial index,
dedupe keys, client item/reminder ids), partial indexes for hot paths (pending deliveries per device,
active devices, pending push, due reminders, expiring rows), `message_sequence` sequence. Optimistic
locking (`version`) on user, device, group, circle, item, list, call. No destructive statements.
Rollback: the baseline is forward-only; to roll back the whole schema on a non-production database,
`DROP SCHEMA public CASCADE; CREATE SCHEMA public;` — production rollback is "deploy previous app
version", which runs against this schema. Future migrations: additive only; see docs/DEPLOYMENT.md.

## F. API contracts

See `docs/API.md` and the generated OpenAPI (`/api-docs`). Envelope, error vocabulary and versioning rules
are fixed; request/response shapes are the DTO records.

## G. Security review

See `docs/SECURITY.md` (boundaries, threat table, residual risks, not-implemented list).

## H. Privacy and retention

See `docs/PRIVACY_AND_RETENTION.md` (complete table of every server-side category, purpose, retention,
deletion; what is never stored).

## I. Messaging and delivery

See `docs/MESSAGING_AND_DELIVERY.md` (lifecycle, idempotency, ordering scope, failure matrix, limits).

## J. Calls and realtime

See `docs/CALLS_AND_REALTIME.md`.

## K. AWS architecture

See `infra/terraform` and `docs/DEPLOYMENT.md`. Estimated operational considerations: 2× Fargate
1 vCPU/2 GB tasks, `db.t4g.medium` Multi-AZ, `cache.t4g.small` ×2, ALB, NAT, CloudWatch — order of
US$250–400/month before traffic, plus TURN relay egress and SMS/push provider costs. Budget alarm included.

## L. Test report

**Commands executed** (2026-10-14, Linux x86_64, Temurin/OpenJDK 21.0.12, Maven 3.9.11, PostgreSQL 16.15, Redis 7 local services):

```
./mvnw -B test                               # unit tests: PolicyEvaluatorTest, MessageDeliveryTest, JwtServiceTest,
                                             #   TimeExpressionParserTest, RuleBasedIntentParserTest, UpiServiceTest, TransferSanitizeTest
EXIWAVE_TEST_DB_URL=jdbc:postgresql://localhost:5432/exiwave_test EXIWAVE_TEST_DB_USERNAME=exiwave \
EXIWAVE_TEST_DB_PASSWORD=exiwave EXIWAVE_TEST_REDIS_HOST=localhost ./mvnw -B -Pit verify
                                             # integration: AuthFlowIT, PrivacyMessagingIT, CallAndAssistantIT (real PostgreSQL + Redis)
```

| Category | Result |
|---|---|
| Compilation | **passed** (`mvn compile`, `mvn package` → `target/exiwave-backend-0.1.0-SNAPSHOT.jar`) |
| Unit tests (surefire) | **27 run, 0 failures, 0 errors, 0 skipped** — PolicyEvaluatorTest 14, MessageDeliveryTest 3, TimeExpressionParserTest 3, RuleBasedIntentParserTest 2, UpiServiceTest 2, JwtServiceTest 2, TransferSanitizeTest 1 |
| Integration tests (failsafe, real PostgreSQL + Redis, Flyway V1 applied, Hibernate schema validation on) | **16 run, 0 failures, 0 errors, 0 skipped** — AuthFlowIT 6, PrivacyMessagingIT 7, CallAndAssistantIT 3; run twice consecutively with identical results |
| Live smoke (dev profile, `java -jar`) | health liveness/readiness UP; `/api-docs` 200 (OpenAPI 82 KB); `/actuator/prometheus` 401 without internal token |
| Live STOMP (Node `@stomp/stompjs` client) | bad token → ERROR "Your session is no longer valid."; subscribe `/user/queue/events` → `message.new` frame received for a REST send; STOMP ack PERSISTED → sender received `receipt` envelope; raw `/queue/*` subscribe → session closed; presence online/offline tracked |
| Security tests | executed as part of the ITs: other user's device revoke → 404; internal endpoint without token → 401, with user token → 403; token tamper/wrong key → rejected (unit); refresh reuse → family revoked; block bypass via group → not delivered; member cannot change roles → 403; outsider signalling → 403; malformed/oversized payloads → 400/413; discovery rate limit → 429; confirmation replay → 409 |
| Reliability tests | **not written**: DB/Redis outage behaviour is implemented (fail-closed / local fallback) but needs fault-injection tests |
| Performance tests | **not written**; plan in docs/CAPACITY.md |
| Container image / CI / Terraform | **not run** here (no Docker daemon; CI needs the repo on GitHub) |
| External integrations | Expo push, OpenAI-compatible AI, TURN, SMS: **not verified** |

**Defects found and fixed during verification**
1. `Decision.notify` record component clashed with `Object.notify()` → renamed `notifyAllowed` (compile error).
2. Nested Spring Data repository interfaces were not scanned → `@EnableJpaRepositories(considerNestedRepositories = true)`.
3. `policy_schedule_window.day_of_week` SMALLINT vs entity `int` → entity uses `short` (caught by `ddl-auto=validate`).
4. **Contact discovery could never match**: registration hashed `HMAC(pepper, e164)` while discovery hashed `HMAC(pepper, "sha256:"+SHA256(e164))`. Unified on the latter derivation (ADR-0002 updated).
5. JVM default timezone `Asia/Calcutta` rejected by PostgreSQL → tests and app pin UTC.
6. STOMP ERROR frames showed the channel wrapper text instead of the user-safe reason → root-cause error handler.
7. Test harness: helper names shadowed MockMvc builders; persistent DB/Redis across runs → run-unique phone numbers and per-sign-in client addresses.

## M. Deployment guide

`docs/DEPLOYMENT.md`.

## N. Remaining work (concrete)

1. Push to `evolvexinnovations/exiwave` and run the CI workflow (image build + Trivy + OWASP need the GitHub runner).
2. SMS provider adapter + credentials (AWS SNS or a regional provider) — sign-in is non-functional without it.
3. Expo push: verify the adapter against the live service with a real token; configure `EXPO_PUSH_ACCESS_TOKEN`.
4. TURN (coturn) deployment and `EXIWAVE_TURN_*` secrets; TURN bandwidth metering.
5. Client cryptographic protocol (key agreement/ratchet using the device key bundles) before any E2E claim.
6. WAF rate rules on the ALB; private listener/VPN for `/internal/*` and Prometheus scraping.
7. Reliability tests (DB/Redis fault injection) and the load-test plan in docs/CAPACITY.md.
8. YouTube/Spotify: decide on official API usage after policy review; today handoff links only.
9. Razorpay merchant flow (server-side order + signature verification) if/when approved.
10. Recovery second factor (recovery code) and SIM-swap mitigation (re-verify on new device + notify old devices via `security.event` push — the push type exists, the trigger is not wired).
11. Mobile client: repoint `src/core` to `/api/v1/auth/otp/*`, `/user/queue/events`, Expo token endpoint `PUT /api/v1/devices/me/push-token`, and remove `X-ORG-SLUG`.

## O. Capacity validation

Nothing measured. Assumptions, limits by owner and the k6 plan with exit criteria are in `docs/CAPACITY.md`.
No concurrent-user figure is claimed.
