# ExiWave Connect + Admin Console — Implementation Plan

Executed in order in one autonomous session (2026-10-26). Status per milestone is in `IMPLEMENTATION_STATUS.md`.

| # | Milestone | Scope delivered |
|---|---|---|
| 1 | Reconnaissance | Inspected `exiwave` (backend), `exiwave-backend` (stale copy), `exiwave-web`; baseline builds/tests executed (see `IMPLEMENTATION_BASELINE.md`). |
| 2 | Shared foundation | `V22__exiwave_connect.sql`; organizations, memberships, invitations, platform admins; `ConnectAccess` + `Permission`; org-scoped audit (`audit_event.org_id`); `SecretCipher`; `OutboundHttp` (SSRF guard); console shell, router, shared UI kit. |
| 3 | Admin Console | Overview (KPIs, usage, health, activity, pending, top services, org distribution, integrations), Organizations (+detail, status, assign admin), Users & Roles (platform roles, suspension), Systems & Connectors, Workflows (disable/enable), Services, Messages, API Management, Security & Compliance, Audit Logs, Analytics, Settings, global search. |
| 4 | Connect workspace | Dashboard, Workflows list, Connectors (CRUD, test, diagnostics), Systems & APIs (API keys, endpoints), Services Catalog (+applications), Messages, Tasks & Tickets, Citizens & Users, Analytics (+CSV), Audit, Settings, search, org switcher. |
| 5 | Visual editor | React Flow canvas, palette (click/drag), typed node cards with ports, schema-driven inspector, validation overlay, autosave with optimistic locking, templates, test runs with path highlighting, publish / submit-for-approval, versions + restore, webhook secret reveal/rotate, run published version. |
| 6 | Execution engine | DB-queue workers (SKIP LOCKED), node contracts, triggers (manual/API/webhook/schedule/form), retries, step + execution timeouts, cancellation, idempotency, orphan recovery, heartbeat, metrics. |
| 7 | Integrations & notifications | HTTP API / SMTP / SMS-gateway / sandbox connectors, encrypted credentials, health checks, call diagnostics, in-app inbox, citizen submission + "my requests" APIs. |
| 8 | Verification | 19 new unit tests, 10 new integration journeys, 13 web tests, Playwright crawl + UI lifecycle scripts. |
| 9 | UI refinement | Compared against both reference designs; responsive breakpoints (1400/1200/960/640); fixed label click-forwarding bug, null-field handling, chart ticks, mobile drawer. |
| 10 | Audit & delivery | Docs, patch for the backend, files written to `exiwave-web`, Terraform variables prepared (not applied). |
