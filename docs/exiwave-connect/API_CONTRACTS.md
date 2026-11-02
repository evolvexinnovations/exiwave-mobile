# ExiWave Connect — API contracts

Conventions (existing, kept): base `/api/v1`; JWT bearer; responses wrapped in
`ApiResponse {success, data, error{code,message,details}}`; list endpoints return `PageResponse` (`page`, `size` ≤ 100);
org-scoped routes live under `/connect/orgs/{orgId}/…` and are authorized by `ConnectAccess.require` (non-member → 404,
member without permission → 403); `Idempotency-Key` header honoured on create/run endpoints; OpenAPI via springdoc
(`/v3/api-docs`, disabled in prod).

**Difference from the brief:** the brief's illustrative routes (`/organizations/:id`, `/workflows/:id/publish`) are mapped to the
existing org-scoped prefix so tenant checks stay in one place: `/connect/orgs/{orgId}/workflows/{id}/publish`.

## 1. Existing (implemented, `ac0b8eb`)
Organizations, members, invitations, workflows (draft/validate/submit/publish/disable/enable/duplicate/archive/versions/restore/
runs/test), executions (list/export/detail/retry/cancel), connectors (CRUD/test/enable/disable/calls), services, requests,
tasks, notifications, API keys, audit, node-types, public triggers (`/public/connect/workflows/{id}/runs`, `/public/connect/hooks/{token}`),
platform admin (`/admin/**`). Full list: `docs/exiwave/API_CONTRACTS.md`.

## 2. New / changed (planned)

### Business accounts (M1 — built; controller `connect/web/BusinessController.java`)
| Method & path | Permission | Notes |
|---|---|---|
| `GET /connect/orgs/{orgId}/business-accounts` | ORG_VIEW | |
| `POST /connect/orgs/{orgId}/business-accounts` | ORG_MANAGE | `{handle, displayName, about?}` → creates the BUSINESS user + agent device keys. Handle `^[a-z0-9][a-z0-9._-]{2,29}$`, unique. |
| `GET /connect/orgs/{orgId}/business-accounts/{id}` | ORG_VIEW | |
| `PATCH /connect/orgs/{orgId}/business-accounts/{id}` | ORG_MANAGE | displayName, about, status ACTIVE/PAUSED, expectedVersion. Renaming removes the verified badge; orgs cannot set or lift SUSPENDED. |
| `POST /connect/orgs/{orgId}/business-accounts/{id}/rotate-keys` | ORG_MANAGE | new signed prekey; previous version kept (RETIRED) so in-flight messages still open |
| `GET /admin/business-accounts?q=` | platform admin | |
| `POST /admin/business-accounts/{id}/verify` `{verified}` | platform admin | badge + listing |
| `POST /admin/business-accounts/{id}/suspend` · `/unsuspend` | platform admin | |
| `GET /businesses?q=&page=` | any signed-in user | verified + active only; `{id, userId, handle, displayName, avatarUrl, verified}` |
| `GET /businesses/{handle}` | any signed-in user | resolves deep links |

### Catalog (M1 — built)
| `GET/POST /connect/orgs/{orgId}/catalog/items`, `GET/PUT/DELETE …/catalog/items/{id}` | SERVICE_VIEW / SERVICE_MANAGE | paged; filters `type, category, status, q`; links and images must be https on an allowed domain; price ⇔ currency; unique external id; `expectedVersion` |
| `PATCH /connect/orgs/{orgId}` with `profile {industry, logoUrl, website, contactEmail, contactPhone, allowedLinkDomains[]}` | ORG_MANAGE | allowed domains replace the planned `/settings/allowed-domains` route |

### Conversation workflows (M2 — built)
| `GET /connect/node-types` | signed in | now also returns `kind: CONVERSATION`, `portField` (menus/buttons/switch: option ids are extra output ports) and `waitsForInput` |
| `POST /connect/orgs/{orgId}/workflows/{id}/simulate` `{messages:[{text?, choice?, token?, label?}] (1–40)}` | WORKFLOW_VIEW | replays the chat against the **draft** with the real engine; read-only (no sends, no connector calls, no tasks; the published catalog is read). Returns `{transcript:[{from: customer\|business\|system, body, note}], trace, status, waitingNode, vars, validation}` |
| `POST …/workflows/{id}/test`, `…/runs` | — | **400** for conversation workflows ("use Simulate chat") |

### Workflows (M3)
| `POST /connect/orgs/{orgId}/workflows/{id}/pause` · `/resume` · `/retire` | WORKFLOW_PUBLISH | aliases of disable/enable/archive with the new lifecycle names |
| `POST /connect/orgs/{orgId}/workflows/{id}/rollback` `{versionId}` | WORKFLOW_PUBLISH | re-activates an earlier immutable version; audited |
| `POST /connect/orgs/{orgId}/workflows/{id}/simulate` `{messages:[…]}` | WORKFLOW_VIEW | runs the draft against a scripted conversation; no side-effecting connector calls (SANDBOX only) |
| `GET /connect/orgs/{orgId}/workflows/{id}/export` · `POST …/workflows/import` | WORKFLOW_VIEW / WORKFLOW_EDIT | validated JSON (`schemaVersion`) |
| `GET /connect/orgs/{orgId}/conversations?status=&page=` · `/{id}` | EXECUTION_VIEW | state + steps + version; **no message content** |

### Messaging (M4) — existing endpoints, no new family
Unchanged: `POST /messages/direct`, `GET /messages/sync`, `POST /messages/ack`, `GET /messages/keys/{userId}` (returns the
business agent device bundle like any device). New `MessageBody` kinds are inside the encrypted body:
```jsonc
{ "kind":"bmenu", "text":"1. Shop Products\n2. Latest Offers…", "sentAt":"…",
  "bmenu":{ "title":"Welcome to Fashion Hub!", "items":[{"id":"shop","label":"Shop Products"}], "token":"t_8f2…" } }
{ "kind":"bselect", "target":"<clientMessageId of the menu>", "token":"t_8f2…", "choice":"shop", "sentAt":"…" }
```

### Events & alerts (M6)
| `POST /public/connect/hooks/{token}` | HMAC | headers `X-ExiWave-Timestamp`, `X-ExiWave-Signature: sha256=hex(HMAC(secret, ts + "." + body))`, body must contain `eventId`; 401 bad sig / stale ts, 409→200 `{duplicate:true}` on replay, 413 > 256 KiB |
| `GET/POST /connect/orgs/{orgId}/alert-rules`, `PATCH …/{id}` | new ALERT_MANAGE | |
| `GET /connect/orgs/{orgId}/alerts?severity=&status=` · `/{id}` | new ALERT_VIEW | delivery timeline |
| `POST /connect/orgs/{orgId}/integrations/{id}/disable` | CONNECTOR_MANAGE | kill switch, immediate |

### Errors (new codes)
`CONNECT_BUSINESS_HANDLE_TAKEN`, `CONNECT_URL_NOT_ALLOWED`, `CONNECT_SELECTION_STALE` (internal), `CONNECT_EVENT_STALE`,
`CONNECT_EVENT_SIGNATURE`, `CONNECT_QUOTA_EXCEEDED`.


## As built (Milestones 3–7, 2026-10-30) — supersedes the planned rows above where they differ
All under `/api/v1`. Org routes check permissions in the services (`ConnectAccess`); other organizations get 404.

### Business chats (M3)
| Endpoint | Permission | Notes |
|---|---|---|
| `GET /connect/orgs/{orgId}/conversations?status=&businessAccountId=&page=&size=` | TASK_VIEW | newest first; customer shown by name, never phone |
| `GET /connect/orgs/{orgId}/conversations/counts` | TASK_VIEW | `{active, handoff}` |
| `GET /connect/orgs/{orgId}/conversations/{id}` | TASK_VIEW | + messages of a handed-off chat (decrypted for staff, audited `CONVERSATION_VIEWED`); `canReply` |
| `POST /connect/orgs/{orgId}/conversations/{id}/reply` `{text ≤ 2000}` | TASK_MANAGE | HANDOFF only; sent as the business; 403 when the customer's privacy refuses |
| `POST /connect/orgs/{orgId}/conversations/{id}/close` `{message?}` | TASK_MANAGE | resolves the handoff task, hands back to the assistant |
| `POST /connect/orgs/{orgId}/workflows/{id}/versions/{versionId}/rollback` | WORKFLOW_PUBLISH | earlier version live again; revalidated; in-flight chats keep their version |
| `POST /connect/orgs/{orgId}/executions/{id}/cancel` | EXECUTION_MANAGE | also stops a waiting chat (`WAITING_INPUT` → CANCELLED) |
| `GET /businesses/by-user/{userId}` | any signed-in user | business entry (`verified`, `available`) or 404 for people |

Message bodies (inside the end-to-end sealed payload; `text` always carries a numbered plain-text version):
```jsonc
{ "kind":"bmenu", "text":"How can we help?\n\n1. Shop\n2. Help\n\nReply with a number.", "sentAt":"…",
  "bmenu":{ "title":"How can we help?", "items":[{"id":"shop","label":"Shop"}], "token":"t_8f2…" } }
{ "kind":"bbuttons", "bbuttons":{ "text":"Anything else?", "buttons":[{"id":"__menu","label":"Main menu"}], "token":"t_…" }, "text":"…", "sentAt":"…" }
{ "kind":"bproducts", "bproducts":{ "title":"…", "items":[{ "id":"<catalog item id>", "name":"…", "price":"1499.00", "currency":"INR", "availability":"AVAILABLE" }], "token":"t_…" }, … }
{ "kind":"bcard", "bcard":{ "id":"…", "name":"…", "price":"…", "currency":"…", "description":"…", "url":"https://allowed-domain/…" }, … }
// the customer's tap:
{ "kind":"bselect", "text":"Shop", "bselect":{ "id":"shop", "token":"t_8f2…" }, "sentAt":"…" }
```
Typed text works everywhere (numbers, labels, yes/no words). `menu` / `0` / `home` reopen the main menu. Security alerts use
`bbuttons` with ids `ax_<alertId>_y|n` and token `alert:<alertId>` (always tappable).

### Catalog import (M5)
| Endpoint | Permission | Notes |
|---|---|---|
| `GET/POST /connect/orgs/{orgId}/catalog/sources`, `PUT/DELETE …/{id}` | SERVICE_VIEW / SERVICE_MANAGE | `{name, connectorId, path, itemsPath, mapping{externalId*, name*, description, category, price, currency, url, imageUrl, stock, availability, priceUnit MAJOR|MINOR, currencyFixed}, itemType, publish DRAFT|PUBLISHED, intervalMinutes 15–10080, status}` |
| `POST …/catalog/sources/{id}/preview` | SERVICE_MANAGE | fetch + map, nothing saved; works for SANDBOX connectors (labelled simulated) |
| `POST …/catalog/sources/{id}/sync` | SERVICE_MANAGE | `{outcome SUCCESS|PARTIAL|FAILED, fetched, created, updated, hidden, skipped, warnings[]}`; SANDBOX refused |

Chat step **Checkout Link** `{url, buttonText, text}` — see ARCHITECTURE.

### Webhooks, links and alerts (M6)
| Endpoint | Auth | Notes |
|---|---|---|
| `POST /public/connect/hooks/{token}` | HMAC | `X-ExiWave-Timestamp: <unix s>` (±300 s), `X-ExiWave-Signature: sha256=hex(HMAC_SHA256(secret, ts + "." + rawBody))`, `Idempotency-Key` or `X-ExiWave-Event-Id` (required); replay → 200 `{duplicate:true, executionId}` of the first run. **The old body-only signature is refused.** |
| `POST /public/connect/customer-links/codes` `{businessAccountId | businessHandle, customerRef}` | `X-ExiWave-Key` | `{code "ABCD-2345", expiresAt (15 min), chatText "LINK ABCD-2345", deepLink "exiwave://b/<handle>?link=ABCD-2345"}` |
| `GET /public/connect/alerts/{id}` | `X-ExiWave-Key` | `{status SENT|CONFIRMED|DENIED|EXPIRED|NOT_DELIVERED, notDeliveredReason, responseAt, taskId, …}` |
| `POST /connect/orgs/{orgId}/customer-links/codes` | ORG_MANAGE | same as above, from the console |
| `GET /connect/orgs/{orgId}/customer-links` · `POST …/{id}/revoke` | TASK_VIEW · ORG_MANAGE | |
| `GET /connect/orgs/{orgId}/alerts?status=` | TASK_VIEW | |

In the business chat: `LINK <code>` links, `STOP ALERTS` unlinks. Workflow step **Send Security Alert** `{businessAccountId, customerRef,
severity, title, message, askConfirmation, eventRef}` → ports `sent` / `not_delivered` (`NOT_LINKED`, `RATE_LIMITED`, `NOT_ALLOWED`,
`NO_DEVICES`, `BUSINESS_INACTIVE`).
