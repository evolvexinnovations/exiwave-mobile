# ExiWave Business Connect — platform audit against the master prompt (3 Nov 2026)

Baseline: `main` @ `e67e573` (Round 8 + business trust) plus this round (V44, industry catalogue, self-registration, channel capabilities, builder undo/redo/copy/export/import).
Stack (verified, not assumed):
- **Backend:** Java 21 Spring Boot modular monolith, PostgreSQL 16 + Flyway, Redis.
- **Workflow engine:** DB-queued (`FOR UPDATE SKIP LOCKED`), no broker.
- **Web:** React 18 + Vite; the console is a separate build at `www.exiwave.org/console/`, and the builder uses React Flow.
- **Mobile:** Expo / React Native with X3DH + NaCl end-to-end encryption.
- **Hosting:** AWS ECS Fargate behind an ALB, CloudFront for the static sites, Terraform.

Legend: ✅ built and tested · 🟡 partly · ❌ missing · ⛔ blocked on an external account or approval.

| § | Requirement | State | Evidence / gap |
|---|---|---|---|
| 2 | Register business | ✅ (this round) | `POST /connect/register`; caller becomes ORG_OWNER; per-person limit; `BusinessRegistrationIT` |
| 4 | Industry + sub-industry master data, add without code | ✅ (this round) | `industry` table (30 sectors, 110 types; all 40 named in the prompt present as sector or type); admin UI; i18n labels |
| 4 | Sector templates | 🟡 | 13 templates (retail, recruitment, education, corporate, real estate, automotive, logistics, bank alerts, checkout…); no healthcare/hospitality yet |
| 5 | Channel framework + capability discovery + fallback | 🟡 | Capability registry and step×channel matrix (`/connect/channels`). Live channels are the ExiWave app and Web. Every interactive message already carries a numbered-text fallback and typed numbers/names are understood. External channels aren't connected. |
| 5 | WhatsApp / Telegram / Messenger / Instagram | ⛔ | Need provider accounts (Meta Business + WABA number, bot tokens). Listed honestly as NEEDS_PROVIDER. |
| 5 | SMS / email as conversation channels | 🟡 | Work as **action nodes** (MSG91/SNS, SES). Inbound SMS/email conversations aren't built. |
| 5 | Voice / IVR, website widget | ❌ | Planned. LiveKit calls exist for person-to-person calls, not for business IVR. |
| 6 | Connector framework | 🟡 | HTTP_API (REST/JSON; auth none/API key/bearer/basic), SMTP, SMS gateway, SANDBOX. Has health checks, retries, an SSRF guard, AES-GCM credentials, rate limits and audit. Missing: OAuth2 flows, SOAP/GraphQL presets, DB/queue connectors. |
| 7 | Visual builder | ✅ / 🟡 | Drag/drop, zoom/pan, connect, validate, simulate, test runs, versions, publish/rollback, duplicate. **Added this round:** undo/redo, copy/paste, export/import JSON, a per-step channel hint. Missing: multi-select, debug stepper. |
| 7 | Nodes | 🟡 | 32 node types (triggers, text, menu, buttons, product list/details, checkout link, input, confirmation, handoff, end, fallback, email, SMS, notification, API call, update record, review task, alert, ticket, condition, validate, transform, switch). Missing: media messages, OTP verification, AI agent / intent, delay/wait, loop, parallel, payment, voice, DB query. |
| 8 | Engine | ✅ | Persistent state, version pinning, resume, idempotency keys, timeouts, retries, recovery, tracing, tenant isolation (`ConnectTenantIsolationIT`) |
| 9 | Publish → mobile sync | ✅ | Backend is the source of truth; apps render server messages; new versions don't disturb pinned chats (`BusinessChatIT`) |
| 10 | Unified inbox | 🟡 | Conversations list and handoff with a person replying. Missing: tags, internal notes, assignment to agent/department, SLA. |
| 11 | AI workflow generator | ❌ | Next milestone. Has to use the existing AI provider setting and must not invent endpoints or credentials. |
| 12 | Template marketplace | 🟡 | Templates in the console. No marketplace browsing by sector yet. |
| 13 | Security & compliance | ✅ / 🟡 | RBAC, tenant isolation, encrypted secrets, HMAC webhooks with replay protection, rate limits, audit, verification and fraud checks, reports. DPDP consent records per customer are partial (customer links). |
| 14 | Analytics | 🟡 | Org and platform execution analytics. No CSAT, conversion or agent metrics. |
| — | Business trust (owner's requirement) | ✅ | Category ticks, fraud checks, ₹399/month or yearly Razorpay plans, publish gate (`BusinessTrustIT`) |

## Acceptance scenario (§20) — status
| Step | Covered by |
|---|---|
| 1 Register | `BusinessRegistrationIT`; console E2E `e2e-register` |
| 2 Industry | same |
| 3 Channel | Business account = ExiWave app + Web channel (`/orgs/{id}/channels`) |
| 4–7 Builder, welcome, menu, branches | `BusinessChatIT`, builder E2E |
| 8 External API | `ConnectIT` journey B / C (CALL_API with retries, SSRF guard) |
| 9 Test | simulate + test run (`ConversationSimulatorIT`) |
| 10 Publish | `BusinessTrustIT` (after verification + plan) |
| 11–16 Hi → workflow → menu → branch | `BusinessChatIT`, `BusinessTrustIT` §6 |
| 17–18 Monitor, take over | `BusinessChatIT` handoff |
| 19 Logs | executions + node runs (`ConnectIT`) |
| 20 New version without breaking active chats | `BusinessChatIT` version pinning |

So the §20 scenario passes end to end today on the **ExiWave channel**. On WhatsApp it is blocked until a Meta Business account exists (approval gate: paid / external account).
