# ExiWave Connect — Runbook (business chats, catalog import, alerts)

## Apply & release (owner)
1. In `IdeaProjects/exiwave` on `prod/www-and-connect` (HEAD `bdab69c`), apply the pending patches in this order:
   `exi-spotify-youtube-backend.patch`, `msg91-sms-backend.patch`, `transfer-all-devices-backend.patch`, then
   **`connect-m2-m7-backend.patch`** (cumulative; do **not** also apply `connect-m2-backend.patch` / `connect-m3-backend.patch`).
   `git apply --check <patch>` first; all four apply cleanly on `bdab69c` (verified 2026-10-30).
2. `mvn -B verify -DskipITs=false` (needs PostgreSQL + Redis or Docker). Expected: 485 unit, 53 IT, 0 failures.
3. Migrations V27–V30 are additive. Take an RDS snapshot before deploying anyway.
4. Config: `exiwave.connect.secret-key` (Secrets Manager `connect-secret-key`) **must** be set — business accounts, chat state,
   handoff messages and alert bodies are encrypted with it. Losing it makes them unreadable.
5. Web: `npm ci && npm run build` in `exiwave-web` → upload `dist/` for web.exiwave.org as before.
6. Mobile: `npm install` in `exiwave-mobile`, build the APK, then run the device check below.
7. Tell webhook senders about the new signature: `X-ExiWave-Timestamp`, `sha256=HMAC(secret, ts + "." + body)`, `Idempotency-Key`.

## Device check (E2E on a phone)
Console: create a business account (Business Accounts), ask a platform admin to verify it, publish the "Retail welcome menu" template.
Phone: New chat → Message a business → find it → "Hi" → notice + welcome + menu → tap Shop → product → card → Main menu →
"Talk to the team" → handoff → in the console Conversations, reply → the phone gets it → Close chat → "Hi" works again.
Alerts: console Security Alerts → Create link code → on the phone send `LINK <code>` → post a signed test event → "Was this you?" → No → task.

## Operate
* **Chats not answered:** check the business account is ACTIVE and verified, the org ACTIVE, a greeting workflow PUBLISHED with that
  business. Metrics: `exiwave.connect.chat.inbound|sent|failed|unrouted|undecryptable|reply_refused|rate_limited`. A stuck queue shows
  in `message_delivery` rows for the agent device (`business_account.agent_device_id`) in QUEUED/DELIVERED.
* **Stop a chat:** Executions → the run → Cancel (or Conversations → Close chat).
* **Bad release of a chat workflow:** Workflow → Config → Versions → "Make live" on the previous version. Running chats finish on their version.
* **Catalog import failing:** Product Catalog → source → Preview shows the request error / mapping notes. Nothing is hidden on failure.
* **Alerts not delivered:** Security Alerts shows the reason (not linked, rate limited, blocked, no device, business paused).
* **Customer asks to unlink:** they send `STOP ALERTS`, or Security Alerts → Linked customers → Unlink.
* **Key rotation:** Business Accounts → Rotate keys (old version kept so in-flight messages still open).

## Data retention
Chat state: until the chat closes (24 h idle / 7 days handoff). Handoff messages: 30 days after close. Link codes: 1 day after expiry.
Alerts, run history, tasks: kept (no automatic deletion yet — decide a retention period before banking pilots).
