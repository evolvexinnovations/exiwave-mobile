# ExiWave Connect — Implementation status (ledger)

_Last updated 2026-10-30._

## Deployment state
| Item | State |
|---|---|
| Connect module (orgs, builder, engine, connectors, services, admin console) | Built and tested locally · pushed on branch `prod/www-and-connect` · **not merged, not deployed** |
| www.exiwave.org website infra | Applied by owner (CloudFront `ESG28WYOUVLYU`); content not uploaded |
| web.exiwave.org app infra (`app.tf`) | Committed `39e1b2c`; plan saved by owner (`split.plan`); apply status unknown |
| Milestone 1 | Applied and pushed by owner (`bdab69c`) |
| **Milestones 2–7** | **Built and tested locally only.** Backend: one cumulative patch `connect-m2-m7-backend.patch` on top of `bdab69c` (supersedes `connect-m2-backend.patch` and `connect-m3-backend.patch`); web and mobile files written to `exiwave-web` / `exiwave-mobile`. Nothing committed, pushed or deployed by Claude. |

## Decisions (approved by owner 2026-10-29)
* **D-1** a business is an ExiWave account of type BUSINESS owned by an organization.
* **D-2** hosted agent device: ExiWave holds the business's keys and answers on its behalf; disclosed to customers.

## Milestones
| # | Status | Evidence |
|---|---|---|
| 0 Discovery | DONE | REPOSITORY_AUDIT.md §7 |
| 1 Org, business accounts, roles, catalog | **DONE (local)** | see below |
| 2 Builder (conversation nodes) + simulator | **DONE (local)** | see Milestone 2 report |
| 3 Live business chat runtime | **DONE (local)** | Milestone 3 report |
| 4 Mobile + web companion business chats | **DONE (code + automated tests); on-device run = owner** | Milestone 4 report |
| 5 Retail catalog import + checkout links | **DONE (local)** | Milestone 5 report |
| 6 Webhook hardening + security alerts | **DONE (local)** | Milestone 6 report |
| 7 Industry templates | **DONE (local)** | Milestone 7 report |
| 8 Production readiness | **PARTIAL** — regression, docs, runbook done; load test, staging deploy, device run are owner steps | Milestone 8 report |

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
See Milestone 2.

## Milestone 2 report (2026-10-29)

### Completed
* 4 conversation triggers, 10 chat steps and a Switch step (ARCHITECTURE §5a) in the node catalogue, with dynamic output ports for menus,
  buttons and switch cases.
* `ConversationEngine` (pure, turn-based): menus / buttons / confirmation accept taps, numbers, labels and local yes/no words; stale taps
  re-show the current menu; 2 misses → `other`; question validation by type + bounded regex (ReDoS-safe); product list from the published
  catalog; product card with link; handoff; end / fallback with a Main-menu button; failing actions use the `error` branch or end safely;
  bounded steps per turn (60) and turns per conversation (200). Every rich reply carries a numbered plain-text fallback.
* `TriggerMatcher`: strict greeting detection ("hi, where is my order" is not a greeting), keyword modes, menu commands; Indic scripts kept.
* Validator rules for chat flows (ARCHITECTURE §5a); business-account ownership checked per org.
* Simulator endpoint + console: "Simulate chat" panel in the builder (phone-style chat with tappable menus, product cards, links,
  status/variables, path highlighting on the canvas); chat-step palette, option editor with auto ids, business-account picker, booleans,
  lists; "Retail welcome menu (chat)" template; Run/Test refused for chat workflows.

### Also delivered today (web companion, web.exiwave.org)
WhatsApp-Web-style rail: Chats (All/Unread/Groups), Status (view/post text & photo, phone-compatible payloads), Groups (info, invites,
create, exit), Communities (updates, events, members, invitations), Settings (privacy, notifications, linked devices, chats, help,
**Log out = server-side device revoke**), Profile (photo, name, about, photo visibility).

### Tests executed
| Check | Result |
|---|---|
| `ConversationEngineTest` (9 tests: retail flow, typed/number/label answers, stale taps, question validation, confirmation + handoff, empty catalog, failing action, trigger matching, validator rules) | PASS |
| `ConversationSimulatorIT` (validate → simulate Hi → menu → products → card; non-greeting doesn't start; DRAFT items hidden; handoff simulated with no task; test/run refused; publish OK; other org 404) | PASS |
| Full backend suite (`mvn -B verify -DskipITs=false`) | PASS — 471 unit, 45 integration, 0 failures |
| Web: `tsc`, `vitest` (32 tests incl. dynamic ports, option ids, retail template, status codec), `vite build` | PASS |
| Browser: builder with retail template → pick business → valid → Simulate chat Hi → Shop → product → card + Main menu (Playwright) | PASS |

### Deployment status
Local only. Backend delivered as `connect-m2-backend.patch` on top of commit `bdab69c`; web files written to `exiwave-web`.

### Next: Milestone 3
V27 (inbound inbox, conversation state, WAITING_INPUT), router (selection → menu command → keywords → greeting → fallback), agent-device
decrypt / seal, `sendAsBusiness`, version pinning, rollback endpoint; IT: an API client sends an encrypted "Hi" to the business account via
`/messages/direct` and receives the encrypted menu via `/messages/sync`.



## Milestone 3 report — live business chats (2026-10-30)

### Completed
* **Hosted agent runtime** (`conversation/BusinessChatRuntime`): every message a customer sends to a business account is received by
  its agent device, opened server-side (X3DH/secretbox, D-2), routed and answered with replies sealed to each of the customer's devices
  through the normal messaging pipeline (privacy policy, blocks, queues, receipts, push all apply). Low latency (event after commit,
  first reply measured at ~0.6 s locally) plus a 2-second poll as a safety net.
* **Ordering & concurrency**: one worker per business at a time (transaction-scoped Postgres advisory lock — safe with several API
  instances), one customer message per transaction, acknowledged in the same transaction as its replies; a message that cannot be
  processed is acknowledged and counted (`exiwave.connect.chat.failed`) instead of looping.
* **Routing**: waiting chat → handed-off chat (bot stays quiet) → taps (Main menu / catalog item / expired) → `menu`/`0` → keywords →
  greeting → Any Message → fallback with a Main-menu button. Text only; attachments get a polite "text only" reply (or are kept for
  the team during a handoff).
* **Version pinning + rollback**: a chat stays on the workflow version it started with; `POST …/workflows/{id}/versions/{v}/rollback`
  makes an earlier version live (audited, revalidated, draft untouched).
* **Persistence** (`V28`): `connect_conversation` (state AES-GCM encrypted, 24 h idle expiry), run history per chat as a
  `workflow_execution` (`WAITING_INPUT` while waiting; steps and branch names only — **no message text, no answers**).
* **Handoff inbox**: HANDOFF opens a SUPPORT_TICKET; the team reads and answers in **Conversations** (messages kept only for handed-off
  chats, encrypted, purged 30 days after close); closing or resolving the task hands the chat back to the assistant.
* **Disclosure**: first message to every customer states that ExiWave's automated assistant answers for the business and that the team
  can read the chat after a handoff. Business chats are *not* labelled end-to-end encrypted in the apps.
* **Reply window** (privacy): a business may answer someone who wrote to it in the last 24 h even if they accept messages from contacts
  only (evaluated as a contact — blocks, per-person denials, NOBODY, schedules still apply).
* Console: Conversations page (inbox, reply as the business, close), “Make live” (rollback) on versions, chats in Executions as
  “Waiting input”.

### Tests
| Check | Result |
|---|---|
| `BusinessChatIT` — real X3DH client: encrypted Hi → disclosure + welcome + menu; tap → products; stale tap; new version published mid-chat (chat stays on v1, new chats v2); `menu` restart; rollback; handoff → bot quiet → staff read/reply → close → bot again; cancel; fallback; nothing stored in clear; retry refused; non-member 404; paused business silent; blocked customer | PASS (2 tests) |
| JS client using **tweetnacl** (the apps' library) against the dev server — Hi, menu, products, card, menu, handoff | PASS, 636 ms first reply |
| Console Conversations (Playwright): inbox, open, reply, close; customer received both staff messages | PASS |

## Milestone 4 report — apps (2026-10-30)
* Mobile (`exiwave-mobile`): message kinds `bmenu / bbuttons / bproducts / bcard / bselect` (envelope.ts), `BusinessBlock` (tappable
  menus, buttons, product rows, product card with an https-only “Open link” showing the host; product photos are **not** loaded from the
  business's server — that would reveal who opened the chat), only the newest menu is tappable (security alerts always are), business
  notice instead of the end-to-end banner, no call buttons for businesses, business names in chat lists, “Message a business” directory
  (`/businesses`), deep link `exiwave://b/<handle>` (with `?link=<code>` it asks before linking for alerts), en/te/ta/hi strings.
* Web companion: same rendering and taps, business notice, business names.
* Backend: `GET /api/v1/businesses/by-user/{userId}`; the agent seals without taking customers' one-time prekeys (no device-row writes
  racing the customer's own sync — found during the live test).
* Tests: mobile `npm test` all suites PASS (new `business.chat.test.ts`), `tsc` PASS; the app's own `e2ee.ts` against the dev server
  (Hi → menu → products) PASS; web vitest PASS; Playwright web companion: menu → tap → products → older menu disabled → card PASS.
* **Not run: a real phone.** The owner builds the APK and runs E2E_CHECKLIST (Hi → menu → selection → reply). Device `tsc` shows 6 errors
  from packages missing in the device `node_modules` (`libphonenumber-js`, `expo-image-manipulator`, …) — run `npm install`.

## Milestone 5 report — retail (2026-10-30)
* **Catalog import** (`V29`, `catalog/CatalogMapper`, `CatalogSyncService`): REST endpoint of the business's own system via an HTTP connector +
  field mapping (dotted paths, MAJOR/MINOR prices, fixed currency, stock → availability). Exact prices only; links must be https on an
  allowed domain; manual items never overwritten; vanished items HIDDEN (not deleted); 500 items per sync; manual or every 15 min–daily
  (SKIP LOCKED); SANDBOX connectors can be previewed but never imported.
* **Checkout Link** chat step: URL-encoded placeholders, fixed host validated against allowed domains, sent as a card that says payment
  happens on the shop's site and that card details are never asked in chat.
* Console: “Import from your system” (sources, preview, sync now, schedule), “Imported” badge and overwrite warning.
* Tests: `RetailCatalogIT` with a **local stub HTTP server playing the retailer's system (SIMULATED)** — preview, import, partial rows,
  off-domain link dropped, price change, removal → hidden, manual id clash protected, failing system → FAILED without hiding anything,
  chat product → confirmation → checkout link, invalid checkout domains rejected; `CatalogMapperTest` (4); console Playwright with a
  python stub — PASS.

## Milestone 6 report — alerts (2026-10-30)
* **Webhook hardening** (breaking for webhook senders): signature over `timestamp + "." + body`, 5-minute window, event id required
  (`Idempotency-Key` or `X-ExiWave-Event-Id`), replays return `duplicate: true` and start nothing.
* **Customer links** (`V30`): one-time codes (hashed, 15 min, single use) from the console or `POST /api/v1/public/connect/customer-links/codes`
  (API key); the customer sends `LINK ABCD-2345` (or opens the deep link); `STOP ALERTS` unlinks; linking opens the reply window for alerts.
* **Send Security Alert** step: to the linked customer's chat, severity, optional “Was this you?” buttons; “No” → HIGH task; answers
  visible in console and `GET /api/v1/public/connect/alerts/{id}`; 10 alerts/hour/customer; body encrypted; idempotent per run+step.
  The validator refuses alerts that ask for an OTP/PIN/password/card number.
* Console: Security Alerts (alerts, linked customers, link codes); updated webhook instructions.
* Tests: `SecurityAlertsIT` (link with API code, wrong/used code, link-based reach after the 24 h window, signed event → rule → alert →
  “No” → HIGH task, replay, small amount no alert, API status read, unlinked customer, STOP ALERTS, phishing text refused), `ConnectIT`
  webhook cases (bad sig, unsigned timestamp, stale, missing id, replay); live dev-server run with tweetnacl client; console Playwright — PASS.

## Milestone 7 report — industry templates (2026-10-30)
Recruitment, Education, Corporate helpdesk, Real estate, Automotive, Logistics (chat), Banking card alerts, Retail checkout — content only,
no pretended integrations (Call API needs the org's connector, Checkout Link needs its domain). `BusinessTemplatesIT` validates every
template exported from the console (`scripts/export-templates.ts`) and runs 6 sample conversations to their expected end — PASS.
Templates bind the business account automatically when an organization has exactly one.

## Milestone 8 report — production readiness (2026-10-30)
| Check | Result |
|---|---|
| Full backend suite on `bdab69c` + pending owner patches (spotify/youtube, msg91, transfer V27) + `connect-m2-m7-backend.patch` | **PASS — 485 unit, 52 integration, 0 failures** (+ `ConnectTenantIsolationIT`, run separately: PASS) |
| Web `tsc` + vitest (42) + `vite build` | PASS |
| Mobile `npm test` (all suites) + `tsc` (cloud, clean install) | PASS |
| E2E-1 welcome workflow | PASS (BusinessChatIT + live JS client) |
| E2E-2 retail catalog | PASS with SIMULATED retailer system (RetailCatalogIT) |
| E2E-3 fraud alert incl. duplicate + unauthorized event | PASS (SecurityAlertsIT, ConnectIT) |
| E2E-4 tenant isolation | PASS (`ConnectTenantIsolationIT`: org A's admin and API key against B's conversations, alerts, links, link codes, catalog items/sources, business accounts, workflows, rollback) |
| E2E-5 version pinning + rollback | PASS (BusinessChatIT) |
| Load test (k6 on staging) | **NOT RUN** — needs staging |
| Real-device run | **NOT RUN** — owner |
| Deploy | **NOT DONE** — owner (see RUNBOOK.md) |

### Known limits / follow-ups
* Throughput per business is bounded by the messaging send limit (600 messages/min per sender) and one worker per business; enough for
  pilots, revisit with the load test.
* `SecretCipher` has no AAD (ciphertext not bound to its row) — fix before banking pilots.
* Product images are not shown in the app (privacy); an image proxy would allow it.
* Catalog sync runs in the API process; long syncs of slow systems hold a scheduler thread (bounded by the HTTP timeouts).

## Risks / blockers
Web and mobile folders not in git · `otp_test_numbers = "*"` · SMS/DLT pending · webhook senders must move to the timestamped
signature · run `npm install` in `exiwave-mobile` on the device.
