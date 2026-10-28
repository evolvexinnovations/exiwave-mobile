# ExiWave Connect — Architecture Decisions

Format: context → decision → consequences. IDs `C-xx` are specific to ExiWave Connect / Admin Console
(the platform-wide ADRs live in `docs/adr/`).

## C-01 New bounded context inside the existing modular monolith
**Context** The backend is a Spring Boot modular monolith with shared security, audit, rate-limit and error infrastructure.
**Decision** Implement everything under `com.exiwave.connect.*` (access, domain, org, workflow, engine, integration, catalog, ops, admin, web), one Flyway migration `V22__exiwave_connect.sql`, no changes to messaging modules.
**Consequences** Same deploy, same auth, same DB. Connect reads `identity` (users, phone hashing, account suspension) through existing services/repositories (documented exception to the "no cross-module repositories" rule, limited to read-only lookups and `AccountLifecycleService.suspend`).

## C-02 Tenancy = organization rows + service-layer enforcement
**Decision** Every org-owned table has `org_id`. A single gate, `ConnectAccess.require(user, orgId, Permission)`, resolves membership + platform role into an `OrgContext`; services then load data only with `findByIdAndOrgId(...)`. Non-members get **404** (no existence oracle) and the attempt is audited `CONNECT_ACCESS_DENIED`. Browser-supplied org ids are never trusted on their own.
**Alternatives** Postgres RLS (stronger, but needs per-request `SET` plumbing and conflicts with the existing pool/transaction patterns) — recorded as a future hardening option.

## C-03 Roles map to permissions in one place
Platform roles: `SUPER_ADMIN` (everything) and `PLATFORM_ADMIN` (read every org + operational controls: create/suspend orgs, disable workflows, revoke API keys). Org roles: `ORG_ADMIN`, `BUILDER`, `OPERATOR`, `VIEWER` → `Permission` sets in `Permission.java`. Code checks permissions, never role names. Suspended orgs are read-only; archived orgs are hidden from members. The last `ORG_ADMIN` / last `SUPER_ADMIN` cannot be removed.

## C-04 Bootstrap of platform administrators
`EXIWAVE_PLATFORM_ADMIN_PHONES` (E.164 list) → `PlatformAdminBootstrap` grants `SUPER_ADMIN` once the account exists (checked every 60 s, audited). Further grants happen in the Admin Console (SUPER_ADMIN only, audited).

## C-05 Invitations by phone number
Members are invited by phone; the invitation stores the same peppered hash identity uses. Only the account whose phone hash matches can accept (consent; no silent membership). 7-day expiry.

## C-06 Database-backed execution engine (no new infrastructure)
**Decision** `workflow_execution` is the queue. Workers claim with `SELECT … FOR UPDATE SKIP LOCKED` (safe across ECS tasks), bounded per-instance concurrency (`engine.workers`), per-org back-pressure (`max-queued`). Node results are persisted per step.
**Why** Matches ADR-0003 (no Kafka yet); volumes are modest; Postgres is already HA-capable. Redis is not used for the queue.
**Guarantees** Only published versions run (test runs use a snapshot of the draft with side effects simulated). DAG-only graphs (validator), cap on node runs (200), execution deadline (5 min), per-step timeout (≤ 60 s), bounded retries (≤ 5, backoff ≤ 30 s, transient failures only), cooperative cancellation, orphan recovery (RUNNING past deadline → TIMED_OUT), duplicate protection via `(workflow_id, idempotency_key)` unique index.

## C-07 Side-effect idempotency per (execution, node)
Notifications and tasks have a unique `(execution_id, node_id)`; a retried node re-uses the existing row instead of sending again. Outbound API calls carry `Idempotency-Key: <executionId>:<nodeId>` (identical across attempts) so receivers can de-duplicate. A user-initiated **Retry** creates a new execution (new keys) — intentionally repeatable and audited.

## C-08 No code execution — templates only
Workflows configure typed nodes; the only dynamic feature is `{{dotted.path}}` lookup (`Templates`). No scripting, SpEL, JS or reflection. Regex rules in VALIDATE run against a work-bounded `CharSequence` (ReDoS guard). Path placeholders are URL-encoded (no path traversal).

## C-09 Outbound HTTP safety (SSRF)
`OutboundHttp` is the only HTTP client: https only, standard ports, no userinfo, every resolved address must be public (loopback, link-local incl. 169.254.169.254, RFC1918, CGNAT, ULA, multicast, IPv4-mapped all rejected), no redirects, connect/request timeouts, 256 KB response cap, hop-by-hop headers stripped, `ProxySelector.of(null)`. Destinations are fixed by the connector base URL (set by org admins); workflow config only supplies the path. Residual risk: DNS rebinding between check and connect → mitigated by egress security groups in AWS (documented).

## C-10 Secrets
Connector credentials and webhook signing secrets: AES-256-GCM (`SecretCipher`, key `EXIWAVE_CONNECT_SECRET_KEY` from Secrets Manager); never serialized (`hasSecret: true` only). Without a key, storing a credential fails (no silent plaintext). API keys: random `exw_live_…`, stored as SHA-256, shown once, rotate/revoke, per-key rate limit.

## C-11 Truthful status
Connectors start `UNVERIFIED`; only a successful health check or real call sets `CONNECTED`; failures set `FAILING`. Sandbox connectors are labelled `SANDBOX`/`SIMULATED` everywhere and are excluded from "Connected Systems". Services expose `integration = OPERATIONAL | CONFIGURED | SIMULATED | UNAVAILABLE` with reasons and cannot be activated when `UNAVAILABLE`. Dashboard metrics are computed from persisted rows; uptime is returned as `available=false` (cannot be measured from inside the platform).

## C-12 Frontend: console inside `exiwave-web`, lazy-loaded, hash routes
The console lives in `src/console/**`, loaded only for `#/console`, `#/admin/*`, `#/connect/:orgId/*` (the chat bundle is unchanged). `HashRouter` because the site is a static S3/CloudFront deployment (no rewrite rules needed). New dependencies: `react-router-dom@6.28.0`, `@xyflow/react@12.3.6` (workflow canvas); dev: `vitest`, `@testing-library/react`, `jsdom`. Charts are small in-house SVG components (no chart library). Shared shell/components serve both products.

## C-13 Console sign-in
Phone + OTP (`/auth/otp/*`, platform `WEB`) using the same identity as the app; QR linking still works. Under the single-device rule this replaces the account's previous WEB session.

## C-14 Delivery
Backend changes are delivered as `exiwave-connect-backend.patch` (repo convention) because a push to `main` deploys to production; web files are written directly to `exiwave-web`.
