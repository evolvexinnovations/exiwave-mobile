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

### Workflows (M2–M3)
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
