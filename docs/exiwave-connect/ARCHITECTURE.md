# ExiWave Connect — Target architecture

_Status: PROPOSED (Milestone 0). Decisions marked **D-n** need owner approval before Milestone 4._

## 1. Principle
Configure in Connect Web → validate & publish → runtime resolves the published version → executes through
the **existing** ExiWave messaging (envelopes, delivery, sync, realtime, push) → results in the dashboard.
No second messaging system, no new broker, no new database. Everything stays inside the modular monolith.

```
 Connect Web (exiwave-web, #/connect/:orgId/*)
   │  REST /api/v1/connect/**  (JWT, ConnectAccess.require(orgId, permission))
   ▼
 connect module ─────────────────────────────────────────────────────────────────────┐
   org / members / roles        catalog (services + NEW catalog items)               │
   connectors + secrets         workflow registry (draft → immutable versions)        │
   alert rules (NEW)            execution engine (DB queue, + NEW WAITING_INPUT)      │
   business accounts (NEW) ◄──► conversation runtime (NEW) ◄──► reply composer (NEW) │
   event inbox (NEW) ◄── POST /api/v1/public/connect/hooks/{token} (HMAC + timestamp)│
 └───────────────────────────────┬──────────────────────────────────▲───────────────┘
                                 │ sendAsBusiness (internal)        │ BusinessMessageReceived
                                 ▼                                  │ (after commit, via inbox table)
 messaging (existing): message_envelope / message_delivery, per-device ciphertext, sync, ack
   ├─ realtime (STOMP /ws, Redis fan-out)     └─ notifications (PushOutbox → Expo/FCM)
                                 ▼
 ExiWave mobile app: business chat screen renders text / menu / buttons / product cards / status,
 replies with a 'select' control or text; push shows only "New message from <Business>".
```

## 2. Business identity (G1)
* **D-1 — A business is an ExiWave account.** New column `app_user.account_type` (`PERSON` default, `BUSINESS`).
  A business account has no phone (synthetic `phone_hash = 'biz:' + sha256(userId)` keeps the existing NOT NULL
  UNIQUE constraint), cannot sign in, and is owned by exactly one organization through
  `business_account(org_id, user_id, handle UNIQUE, display_name, verified, status)`.
  Reusing `app_user` means chats, receipts, blocking, reporting, muting, push and erasure work unchanged.
* Discovery: `GET /api/v1/businesses?q=` (verified, active only), deep link `https://web.exiwave.org/b/{handle}`
  and `exiwave://b/{handle}`. An org can have several business accounts (brands / branches).

## 3. Encryption boundary for business chats — **D-2 (owner decision)**
Mobile already encrypts every message per recipient **device** (X3DH + XSalsa20-Poly1305, `core/crypto/e2ee.ts`);
the server cannot read chat content. A no-code bot must read "Hi" and write a menu, so something on the
business side must hold that device's keys.

| Option | How | Trade-off |
|---|---|---|
| **A (recommended) Hosted business agent device** | The business account gets one server-side device (`platform = CONNECT_AGENT`). Its X25519/Ed25519 keys are generated in the backend; private keys are stored encrypted (AES-GCM, key from Secrets Manager — the existing `SecretCipher`). Mobile needs **no transport change**: it already encrypts to every published device of the recipient. The runtime decrypts in memory only, never logs content, persists only declared non-sensitive variables, and encrypts replies to each of the customer's devices. | Business chats are protected in transit and at rest, but **ExiWave (on the business's behalf) can read them** — the same model as hosted WhatsApp Business. Requires a clear in-chat disclosure. Needs a Java implementation of the client's NaCl construction (BouncyCastle; cross-tested against the mobile tweetnacl code). |
| B Plain business channel | Business chats skip client encryption; envelope bytes are plain JSON. | Simplest, but violates ADR-0004 (no content in clear at rest) and creates a second code path in the client. Not recommended. |
| C Business-run agent | Each business runs its own agent holding the keys. | True end-to-end, but impossible for a no-code product. Possible later as an "advanced" option. |

## 4. Inbound message flow (customer → business)
1. Mobile `POST /api/v1/messages/direct` (unchanged) with a ciphertext for the agent device.
2. `MessagingService` commits as today. A new after-commit listener sees the recipient is a `BUSINESS`
   account and inserts `connect_inbound(envelope_id UNIQUE, delivery_id, business_account_id, sender_id)`
   — the unique key gives duplicate-message protection.
3. Inbound workers (`FOR UPDATE SKIP LOCKED`, same pattern as the engine) decrypt the agent ciphertext in
   memory, parse the `MessageBody`, ack the delivery as `PERSISTED` (server deletes the ciphertext), and call
   the router. Content is never written to logs, audit or execution input beyond the declared variables.
4. **Router precedence** (first match wins):
   1. a `select` control whose `token` matches the conversation's awaiting step → resume that step;
      a stale token (older step / older version / expired) → "That menu has expired" + current menu;
   2. awaiting free-text input (User Input / Form) → resume with the text;
   3. reserved commands `menu`, `0`, `start` → restart the org's entry workflow;
   4. keyword triggers of published conversation workflows (normalized: trim, case-fold, collapse spaces;
      match modes EXACT / WHOLE_WORD / STARTS_WITH);
   5. greeting trigger — only when the whole message is a configured greeting (e.g. "hi", "hello there"),
      so "hi, where is my order 123" is **not** a greeting;
   6. fallback workflow, else the built-in fallback ("Sorry, I didn't understand" + menu + "talk to a person"
      if handoff is configured).
5. The chosen workflow's **published version id** is pinned on the execution and the conversation state.

## 5. Conversation state and the engine (G2, G8)
* New execution status `WAITING_INPUT`. A conversation node that needs an answer (menu, buttons, input,
  confirmation) saves its output, sets `conversation_state(awaiting_node, awaiting_token, expires_at)` and
  yields; the worker is released. The reply resumes the **same execution and version** at that node.
* `conversation_state(org_id, business_account_id, customer_user_id, execution_id, workflow_version_id,
  current_node, awaiting_token, vars jsonb (declared, non-sensitive only), status, expires_at, updated_at)`,
  unique per (business account, customer). Default expiry 24 h, configurable per workflow (5 min – 7 d).
* Publishing a new version affects **new** conversations only; in-progress ones finish on their pinned version.
  Rollback = publish a previous version as active (immutable rows are never edited).
* Limits stay as today (max node runs, execution timeout, per-node timeout/retries) plus: max waits per
  execution, max bounded-loop iterations (100), payload ≤ 64 KiB, per-org concurrent executions and inbound
  rate (quota table, defaults in `exiwave.connect.quotas.*`).

## 5a. Conversation steps (built in M2)
Triggers: Greeting Received (whole message is a greeting; optional "main menu of this business"), Keyword Match (WHOLE_WORD / EXACT /
STARTS_WITH), Any Message (fallback flow), Catalog Selection. Chat steps: Text Message, Service Menu (≤ 10 options → branches + other),
Buttons (≤ 3), Product List (published catalog, ≤ 10, pick → `{{vars.selectedItem}}`), Product Details (card + link), Ask a Question
(TEXT/NUMBER/EMAIL/PHONE/DATE + optional regex, 1–3 attempts → out / invalid), Confirmation (yes / no / other), Human Handoff,
End Conversation (optional Main menu button), Fallback Reply; logic: Switch (cases → branches + default).
Rules enforced by the validator: chat steps need a conversation trigger; graphs stay acyclic ("back to menu" is the Main-menu restart,
not a loop); in chat flows each output connects to one step; option ids are lower-case and not reserved port names; ≤ 25 questions per
flow; variables named like credentials (password, OTP, PIN, card, CVV, token, UPI PIN, Aadhaar…) are rejected.
One engine (`connect/conversation/ConversationEngine`) runs both the simulator and (M3) the live chat; all I/O is behind `Effects`.

## 6. Outbound (business → customer)
* Reply composer turns node output into a `MessageBody`. New client kinds (additive, older clients show `text`):
  `bmenu` (title, items[{id,label,description?}] ≤ 10), `bbuttons` (≤ 3), `bproducts` (≤ 10 cards: title,
  price, currency, imageUrl?, url?), `bcard` (one product/service detail), `bstatus` (status update).
  Every interactive message carries a `token` (random, single-use per step) — selections echo it back.
  Every rich message also sets `text` with a numbered fallback, so unsupported clients stay usable.
* `MessagingService.sendAsBusiness(...)` (internal method, not an HTTP endpoint) seals the body for each of the
  customer's devices with the agent identity and inserts envelopes through the normal path → delivery rows,
  realtime frame, push. Push payloads stay content-free ("New message from Fashion Hub").
* Business-initiated messages (alerts, status updates) are allowed only to customers who have an active
  conversation or an explicit `customer_link` / subscription with that business (see SECURITY_MODEL).

## 7. Catalog (G4)
`catalog_item(org_id, type PRODUCT|SERVICE|SUPPORT|APPOINTMENT|INFO|LINK|WORKFLOW, name, description,
category, image_url, display_order, availability, price_minor, currency, external_id, action_type, url,
workflow_id, locale_overrides jsonb, status DRAFT|PUBLISHED|HIDDEN)`. URLs: https only, host must be in the
org's allow-listed domains. The existing citizen `service_definition` stays (forms); catalog items may point
to it. Catalogs that live elsewhere are read through a `PRODUCT_CATALOG` connector (REST with a declared
mapping) — ExiWave is never the authoritative inventory or price.

## 8. Events, alerts and fraud notifications (G5, G6)
* Webhook ingestion adds `X-ExiWave-Timestamp` (±300 s), signature over `timestamp.body`, and an
  `event_inbox(integration_id, external_event_id UNIQUE, received_at, status, payload_hash)`; duplicates
  return 200 `{duplicate:true}` without side effects. Unknown/disabled integrations → 404, bad signature → 401.
* `alert_rule(org_id, source_integration_id, event_type, severity, template_id, recipient_policy, channel,
  dedup_window, rate_limit, escalation, requires_ack)`, `security_alert`, `notification_delivery` (states
  RECEIVED → VALIDATED → CREATED → ATTEMPTED → ACCEPTED/FAILED → RETRY_SCHEDULED/ESCALATED → ACKNOWLEDGED).
* Recipients are resolved only through `customer_link(org_id, external_ref_hash, user_id)` rows that the
  customer created (e.g. by sending a one-time link code in the business chat) — never from a user id in the
  event. Templates are approved per rule; default fraud template is generic (no amounts, no account numbers).
* Acknowledge = a `select` on the alert's button; it never approves payments or unlocks accounts.

## 9. Mobile (G9)
Extend, don't rebuild: `MessageBody` gets the new kinds; `richKinds.ts` validates them; chat bubbles render
them; tapping an option sends a `bselect` control (like `vote`); the chat header shows the business name,
verified badge and the disclosure from §3; a "Businesses" search screen + deep links; notification
preferences per business (mute / block, existing APIs). No Connect-specific transport.

## 10. What is deliberately NOT added
No message broker (DB queues already used), no new database, no microservice, no arbitrary code/SQL nodes,
no food ordering/delivery, no payment execution.
