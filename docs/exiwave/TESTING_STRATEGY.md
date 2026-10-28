# ExiWave Connect — Testing Strategy

| Layer | Tooling | What is covered |
|---|---|---|
| Backend unit | JUnit 5 + AssertJ (`mvn test`) | `WorkflowLogicTest` (validator: loops, ports, triggers, reachability, config bounds, connector-type compatibility; conditions; VALIDATE rules incl. ReDoS guard; templates incl. code-injection attempt; role → permission matrix), `IntegrationSecurityTest` (SSRF guard for 17 hostile URLs, AES-GCM tamper detection, refusing to store secrets without a key), `NodeHandlersPathTest` (path-traversal encoding, masking) |
| Backend integration | Spring Boot + MockMvc against **real PostgreSQL 16 + Redis 7**, real engine, real local HTTP server (`mvn -Pit verify`) | `ConnectIT` — Journeys A–E end to end, validation, API-key + HMAC webhook triggers, credential non-disclosure, cancellation |
| Frontend unit/component | Vitest + Testing Library + jsdom (`npm test`) | templates structurally valid, graph conversion (ports, issues, run highlighting), formatting, Badge/MetricCard/DataTable/ErrorState/Field, node Inspector (schema-driven form, compatible connectors only, read-only) |
| Type check / build | `tsc --noEmit`, `vite build` | whole web app |
| Browser E2E | Playwright (Chromium) against the running backend + Vite dev server | route crawl of all 26 Admin/Connect screens (no console errors, no failed API calls, no error states); UI-driven workflow lifecycle (create from template → configure trigger + connector → autosave → server validation → add/delete node → dry-run test → publish → versions) |

## Journeys and where they are verified

| Journey | Evidence |
|---|---|
| A — organization administration | `ConnectIT.journeyA_organizationAdministration` (create org, assign admin by phone, accept, settings + validation, builder invited, stranger blocked, last-admin rule, suspend → read-only, audit trail) |
| B — workflow lifecycle | `ConnectIT.journeyB_*` (connector verified, service blocked until operational, draft never runs, dry-run test, publish v1, citizen form → APPROVED + inbox, node-level history, draft edits don't affect live version, disable, duplicate, dashboard numbers) + Playwright UI lifecycle |
| C — integration failure | `ConnectIT.journeyC_*` (unreachable API retried 3×, error branch → one support ticket, connector FAILING, 3 diagnostics rows; no error branch → FAILED with sanitized message, retry; 503→200 retried with the same Idempotency-Key; idempotent run requests) |
| D — security | `ConnectIT.journeyD_*` + `privilegeEscalationIsBlocked` (8 cross-tenant URLs → 404 and no data, IDOR through own org URL, cross-org connector reference rejected, cross-org API key rejected, ≥ 8 DENIED security events, role escalation blocked) |
| E — admin analytics | `ConnectIT.journeyE_*` (uptime unavailable not invented, KPIs from data, date filter changes results, status filters, CSV export) |

## How to run

```bash
# backend (needs PostgreSQL + Redis, or Docker for Testcontainers)
./mvnw test
EXIWAVE_TEST_DB_URL=jdbc:postgresql://localhost:5432/exiwave_test EXIWAVE_TEST_REDIS_HOST=localhost ./mvnw -Pit verify
# web
npm ci && npm run typecheck && npm test && npm run build
```
