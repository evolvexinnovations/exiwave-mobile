# ExiWave Connect — Implementation status (ledger)

_Last updated 2026-10-29._

## Deployment state
| Item | State |
|---|---|
| Connect module (orgs, builder, engine, connectors, services, admin console) | Built and tested locally · pushed on branch `prod/www-and-connect` · **not merged, not deployed** |
| www.exiwave.org website infra | Applied by owner (CloudFront `ESG28WYOUVLYU`); content not uploaded |
| web.exiwave.org app infra (`app.tf`) | Committed `39e1b2c`; plan saved by owner (`split.plan`); apply status unknown |
| **Milestone 1** (this brief) | **Built and tested locally only.** Backend delivered as `connect-m1-backend.patch` (not applied, not committed); web files written to `exiwave-web` (not deployed) |

## Decisions (approved by owner 2026-10-29)
* **D-1** a business is an ExiWave account of type BUSINESS owned by an organization.
* **D-2** hosted agent device: ExiWave holds the business's keys and answers on its behalf; disclosed to customers.

## Milestones
| # | Status | Evidence |
|---|---|---|
| 0 Discovery | DONE | REPOSITORY_AUDIT.md §7 |
| 1 Org, business accounts, roles, catalog | **DONE (local)** | see below |
| 2 Builder (conversation nodes) | NOT STARTED | |
| 3 Runtime | NOT STARTED | |
| 4 Mobile | NOT STARTED | |
| 5 Retail | NOT STARTED | |
| 6 Alerts | NOT STARTED | |
| 7 Templates | NOT STARTED | |
| 8 Production readiness | NOT STARTED | |

## Milestone 1 report

### Completed
* Business accounts: BUSINESS app_user (no phone, cannot sign in) + `CONNECT_AGENT` device with a published key bundle; private keys
  AES-GCM encrypted (`business_agent_key`); communication policy messages = EVERYONE, calls = NOBODY; key rotation keeping the
  previous version; pause/resume; platform verify / suspend; directory search and @handle lookup for app users (verified + active only).
* Server-side implementation of the mobile client's encryption (`connect/business/Nacl.java`, `X3dh.java`, BouncyCastle 1.80),
  **byte-for-byte compatible** with `exiwave-mobile/src/core/crypto/e2ee.ts` in both directions.
* Roles: ORG_OWNER, PUBLISHER, INTEGRATION_ADMIN, SUPPORT_AGENT, AUDITOR added (SECURITY_MODEL §4); only owners/super admins touch the owner role; last-administrator rule counts owners.
* Organization business profile: industry, website, logo, contact email/phone, allowed link domains.
* Catalog items: products/services/support/links/workflow actions with price + currency, availability, external id, action, URL, localization; https + allow-listed domains only; tenant isolated.
* Console: Business Accounts, Product Catalog, Settings → Business profile, Admin → Business Accounts; role list with descriptions.

### Modified / new files
Backend (patch): `V25__connect_business_accounts.sql`, `V26__connect_catalog.sql`, `connect/business/{Nacl,X3dh,AgentKeyMaterial,BusinessAccountService}.java`,
`connect/catalog/CatalogService.java`, `connect/support/LinkPolicy.java`, `connect/web/BusinessController.java`, domain `{BusinessAccount,BusinessAgentKey,CatalogItem}.java`,
edits to `ConnectEnums`, `ConnectRepositories`, `Organization`, `OrganizationService`, `MemberService`, `Permission`, `ConnectDtos`, `identity/{User,Platform,AccountType}`, `pom.xml`;
tests `X3dhInteropTest`, `BusinessRulesTest`, `BusinessCatalogIT`, vectors `src/test/resources/connect/nacl-vectors.{json,gen.js}`.
Web: `connect/{Businesses,Catalog,catalogMath}.tsx|ts`, `admin/Businesses.tsx`, edits to `ConnectApp`, `Settings`, `AdminApp`, `Organizations`, `api.ts`, `types.ts`, `ui/kit.tsx`, `console.css`; test `__tests__/catalog.test.ts`.

### Tests executed (2026-10-29, cloud workspace, PostgreSQL 16 + Redis 7)
| Check | Command | Result |
|---|---|---|
| Backend baseline (prod/www-and-connect + 5 pending patches) | `mvn -B verify -DskipITs=false` | PASS — 451 unit, 41 IT |
| Backend with M1 | `mvn -B verify -DskipITs=false` | PASS — 462 unit, 44 IT, 0 failures |
| Crypto interop vs tweetnacl | `X3dhInteropTest` (6) + real `e2ee.ts openFrom` on Java-sealed vectors via tsx | PASS — 3/3 opened by the actual mobile module |
| Web | `tsc --noEmit`, `vitest run`, `vite build` | PASS — 23 tests (7 new) |
| Live API smoke | dev server + seed script: org → profile → business account → verify → 5 catalog items → directory search as a customer | PASS |
| Console screens | Playwright screenshots of Business Accounts, Catalog (+ edit), Settings, Admin → Business Accounts | PASS — no app errors (dev-server font 403s are a local symlink artifact) |
| Mobile | — | NOT RUN (no mobile changes in M1) |

### Integration status
No external integrations in M1. Product catalogs are entered manually; a catalog connector is Milestone 5.

### Security notes
* Agent private keys are only as safe as the Connect secret key (Secrets Manager `connect-secret-key`); creating a business account fails (503) if that key is not configured.
* `SecretCipher` does not bind ciphertext to the row (no AAD); a DB writer could swap two businesses' key blobs. Low risk (needs DB write access); fix with AAD in M8.
* Directory paging filters org status after the query, so a page can be shorter than `size` when an org is suspended (correctness of results is unaffected).

### Deployment status
Local only. Nothing committed, pushed or deployed.

### Remaining / next
Milestone 2: conversation node types (Greeting/Keyword/Menu-selection triggers; Welcome, Text, Service menu, Buttons, Product list/detail,
User input, Confirmation, Handoff, Fallback, End), validator rules, builder palette and a conversation simulator.

## Risks / blockers
Web and mobile folders not in git · mobile lockfile out of sync · `otp_test_numbers = "*"` · SMS/DLT pending · M1 patch must be applied
after the 5 pending patches (it was built on top of them).
