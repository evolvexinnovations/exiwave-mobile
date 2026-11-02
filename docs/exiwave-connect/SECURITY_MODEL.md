# ExiWave Connect — Security model and threat assessment

## 1. Trust boundaries
Customer device (ExiWave app) · Org staff browser (Connect Web, web.exiwave.org) · Backend (single trust zone) ·
External systems (connectors, webhooks) · Platform admins.

## 2. Controls that already exist (verified)
JWT auth on all `/api/v1/**` except `/public/**`; `ConnectAccess.require` on every org route (404 for non-members);
permission matrix enforced server-side; SSRF guard (`OutboundHttp`: https/http only, DNS resolved and private/loopback/
link-local/metadata ranges blocked unless `allowPrivateNetwork`, redirects re-checked, response size cap); AES-GCM secrets,
masked in API responses; HMAC webhooks; hashed API keys; per-node timeouts/retries; audit log; rate limiting (Redis,
per-instance fallback); constrained `{{…}}` templating with no code execution; CSP on web.exiwave.org.

## 3. Threats and required controls for the new scope
| Threat | Control (planned) | Test |
|---|---|---|
| Cross-tenant access (workflows, catalog, conversations, alerts, credentials) | org_id on every row; `ConnectAccess` on every route; runtime resolves org **from the business account the message was addressed to**, never from the body | ConnectIT tenant matrix (each endpoint × foreign org → 404) |
| Greeting to retailer A shows retailer B's menu | router keyed by `business_account_id` from the envelope recipient; cache keys include it | runtime IT with two orgs |
| Business key compromise (Option A) | private keys AES-GCM encrypted with a Secrets-Manager key; never logged; rotation endpoint; revoking the agent device drops pending deliveries (existing behaviour) | unit: key never serialized; IT: rotate |
| Platform can read business chats (Option A) | disclosure in chat header + first message; no content persisted; content excluded from logs (`LogRedaction` test) | log-scan test |
| Webhook forgery / replay | HMAC over `timestamp.body`, ±300 s window, `event_inbox` unique event id, 256 KiB cap, constant-time compare | IT: bad sig, stale ts, replay |
| Caller-supplied recipient in alert events | recipients only via customer-created `customer_link`; unknown ref → alert recorded as `UNROUTABLE`, nothing sent | IT |
| Alert spoofing to users | only VERIFIED business accounts may send alerts; approved templates only; generic default text | unit + IT |
| Alert floods | per-rule dedup window + per-customer and per-org rate limits; suppression recorded | IT |
| Chat reply used to authorize money movement | no node may treat a chat reply as authorization for payments/transfers/unlocks; validator rejects `CALL_API` nodes tagged `FINANCIAL_ACTION` after a chat input without an explicit separately-reviewed integration flag | validator unit test |
| SSRF via connector or product image/checkout URLs | `OutboundHttp` for server calls; client links https-only and host in `org_allowed_domain` | unit |
| Unsafe redirects / schemes in menus | URL validator rejects `javascript:`, `data:`, `intent:`, http | unit |
| Resource exhaustion | node-run cap, execution timeout, max waits, loop cap 100, payload 64 KiB, per-org quotas, inbound rate per customer (e.g. 30 msg/min) | IT |
| Unauthorized publication | WORKFLOW_PUBLISH permission; role "Workflow Designer" cannot publish; audit event with version + user | IT |
| Malicious connector config | admin-only (CONNECTOR_MANAGE/INTEGRATION_ADMIN); test-connection uses `GET`/`HEAD` or a declared safe endpoint only | unit |
| Sensitive data in variables/logs | connector call logs already store only method/path/status/duration (no headers, no bodies); **new:** secret-like variable names rejected for persistence, and node outputs (today: full API response ≤ 16 000 chars in `node_execution`) redacted for keys named `authorization`, `password`, `otp`, `card`, `cvv`, `pin`, `token` | unit |
| Account takeover → console takeover | **release blocker:** `otp_test_numbers = "*"` must be removed before any public use | config check |

## 4. Roles (brief §6 → implementation)
| Brief role | Org role | Notable permissions |
|---|---|---|
| Platform Administrator | PLATFORM_ADMIN / SUPER_ADMIN (exist) | verify businesses, suspend orgs |
| Organization Owner | ORG_OWNER (new) | everything incl. delete org, transfer ownership |
| Organization Administrator | ORG_ADMIN (exists) | all org permissions except ownership |
| Workflow Designer | BUILDER (exists, renamed in UI) | edit, test, simulate — **not** publish |
| Workflow Publisher | PUBLISHER (new) | publish, pause, rollback |
| Integration Administrator | INTEGRATION_ADMIN (new) | connectors, secrets, webhooks, API keys |
| Operations Analyst | OPERATOR (exists) | executions, retries, tasks, analytics |
| Support Agent | SUPPORT_AGENT (new) | conversations (metadata), handoff queue, tasks |
| Read-Only Auditor | VIEWER (exists) + AUDIT_VIEW | read-only incl. audit |

## 5. Not claimed
No regulatory compliance (RBI, PCI-DSS, HIPAA, DPDP) is claimed. Banking/health workflows need a separate review before
production use. End-to-end encryption is not claimed for business chats under Option A.


## 6. As built in Milestones 3–7 (2026-10-30)
* **Hosted agent (D-2):** business-chat messages are decrypted by ExiWave to be answered. The apps say so (first message of every
  business chat + a notice in place of the end-to-end banner); business chats are never labelled end-to-end encrypted.
* **What is stored:** conversation working state (answers to questions) AES-GCM encrypted, deleted when the chat closes; run history
  with step and branch names only; messages only for chats handed to a person (encrypted; 30 days after close). Alert bodies encrypted.
* **Reaching customers:** a business can message a person only (a) within 24 h after that person wrote to it, or (b) while the person
  has linked their account for alerts. Both are evaluated as "contact" by the normal policy engine — blocks, per-person denials,
  NOBODY / selected-people, schedules and quiet hours still apply.
* **Webhooks:** HMAC over timestamp + body, 5-minute window, mandatory event id with de-duplication → no replay.
* **Alerts:** never ask for secrets (validator), every alert carries "will never ask for your OTP, PIN or password", "No" escalates
  to a HIGH task, 10 alerts / hour / customer, link codes single-use and hashed, 5 redemption attempts / 15 min per user.
* **Links shown to customers:** https on the organization's allow-listed domains only (catalog import, product cards, checkout links;
  placeholder values URL-encoded, host fixed at build time). Product photos are not loaded by the apps from business servers.
* **Catalog import:** read-only GET through the connector's SSRF guard; sandbox data never imported; manual items never overwritten.
* **Abuse limits:** 20 inbound messages / minute per customer per business; directory/by-user lookups rate limited.
