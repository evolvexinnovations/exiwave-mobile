# API contracts (v1)

Base: `/api/v1`. All responses JSON. Success: `{ "success": true, "message": "OK", "data": … }`.
Error: `{ "success": false, "errorCode": "<ErrorCode>", "message": "<user-safe>", "reference": "<id>", "details": {field: problem}? }`.
Every response carries `X-Request-Id` (= `reference`). Clients may send `Idempotency-Key` on
POST/PUT/PATCH to make a retry return the stored response (24 h, per user).

Error codes (closed set, mirrors the client's `errorCodes.ts`): `UNAUTHENTICATED SESSION_EXPIRED INVALID_TOKEN SESSION_REVOKED
ACCOUNT_TERMINATED ACCOUNT_SUSPENDED FORBIDDEN PERMISSION_DENIED COMMUNICATION_NOT_ALLOWED CONFIRMATION_REQUIRED NOT_FOUND
RESOURCE_NOT_FOUND BAD_REQUEST VALIDATION_FAILED PAYLOAD_TOO_LARGE UNSUPPORTED_MEDIA_TYPE BUSINESS_RULE_VIOLATION CONFLICT
DUPLICATE_RESOURCE INVALID_STATE RATE_LIMITED TOO_MANY_ATTEMPTS QUOTA_EXCEEDED DEPENDENCY_UNAVAILABLE INTERNAL_ERROR`.

Versioning: paths are versioned (`/api/v1`). Backward-compatible additions (new optional fields,
new endpoints) ship under v1; a breaking change gets `/api/v2` alongside v1 with a documented
deprecation window. Unknown JSON fields are ignored by the server, so clients may be ahead.

Full machine-readable spec: `GET /api-docs` (OpenAPI 3) and `/swagger-ui` (non-prod).

## Auth
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/auth/otp/request` `{phoneNumber}` | none | → `{challengeId, codeLength, expiresInSeconds, resendAfterSeconds, delivered}`; identical shape whether or not an account exists. 5/15 min per number, 20/10 min per IP. |
| POST | `/auth/otp/verify` `{phoneNumber, code, device:{name,platform,appVersion}, deviceId?}` | none | → `{token, accessTokenExpiresAt, refreshToken, userId, deviceId, sessionId, newAccount}`. 5 wrong codes burn the challenge. |
| POST | `/auth/refresh` header `X-Refresh-Token` | none | rotates; replay of a rotated token outside a 60 s retry grace revokes the whole family (`SESSION_REVOKED`). |
| POST | `/auth/logout` header `X-Refresh-Token` | optional | revokes that session. |
| GET | `/auth/sessions` · DELETE `/auth/sessions/{id}` · POST `/auth/sessions/revoke-others` | bearer | |

Example error: `POST /auth/otp/verify` wrong code → `400 {"success":false,"errorCode":"VALIDATION_FAILED","message":"The code is incorrect or has expired.","reference":"a1b2c3d4e5f6"}`

## Users & devices
`GET/PATCH /users/me` · `GET /users/me/export` (JSON of everything held) · `POST /users/me/delete` (30-day grace; signing in cancels)
`GET /devices` · `PATCH /devices/{id}` · `DELETE /devices/{id}` (revokes sessions, queue, push, keys)
`PUT/DELETE /devices/me/push-token {pushToken, provider:"expo"}` · `PUT /devices/me/keys {identityKey, signedPrekey, oneTimePrekeys[]}` · `POST /devices/me/keys/one-time [..]`

## Contacts
`POST /contacts/discover {digests:[sha256(e164)…≤500]}` → matches `{digest,userId,displayName,alreadyContact}` (20/h) ·
`GET /contacts?page&size` · `POST /contacts {userId, alias?}` · `DELETE /contacts/{userId}` · `GET /contacts/profile/{userId}` (id, displayName, about only) ·
`GET /contacts/blocks` · `PUT/DELETE /contacts/blocks/{userId}`

## Privacy
`GET /privacy/policy` → full own policy incl. `version`.
`PATCH /privacy/policy` partial: `callBase|messageBase ∈ EVERYONE|CONTACTS_ONLY|SELECTED_PEOPLE_ONLY|NOBODY`, `unknownContactMode ∈ ALLOW|REJECT`,
`callScheduleEnabled, messageScheduleEnabled, quietHoursEnabled, quietStart "22:00", quietEnd "07:00", dndEnabled, dndUntil, timezone (IANA), readReceiptsEnabled, expectedVersion` (409 on mismatch).
`PUT /privacy/policy/schedule/{CALL|MESSAGE} {windows:[{dayOfWeek 1-7, start, end}]}` (end ≤ start = overnight) ·
`PUT /privacy/policy/people/{userId} {channel, allow, bypassSchedule, bypassQuietHours}` · `DELETE /privacy/policy/people/{userId}/{channel}` ·
`POST /privacy/policy/overrides {channel, mode OPEN|CLOSED, until}` · `DELETE /privacy/policy/overrides/{id}` ·
`GET /privacy/check?userId&channel` → `{allowed}` only.

## Messages
`POST /messages/direct {recipientUserId, clientMessageId, contentType, header?, ciphertext(b64 ≤64 KiB), deviceCiphertexts?{deviceId:b64}, ttlSeconds?}`
→ `{envelopeId, clientMessageId, sequence, acceptedAt, expiresAt, queuedDevices, skippedDevices, duplicate}`; `403 COMMUNICATION_NOT_ALLOWED` when policy denies.
`POST /messages/group {groupId, …}` (membership-authorized; blocks still enforced).
`GET /messages/sync?limit` → `{envelopes:[{deliveryId, envelopeId, senderId, senderDeviceId, clientMessageId, conversationType, groupId, contentType, header, ciphertext, sequence, sentAt, expiresAt, state}], hasMore}`
`POST /messages/ack {acks:[{envelopeId, state DELIVERED|PERSISTED|READ}]}` · `GET /messages/keys/{userId}` (policy-checked).
System envelopes: `contentType=receipt` body `{envelopeId, clientMessageId, recipientId, state, at}`; `contentType=group-event` body `{groupId, event, actorId, subjectId}`.

## Groups · Circles · Status · Transfers · Calls · Lists · Reminders · Memory · Backups · Assistant · Reports · Payments
See the OpenAPI document; shapes are the DTO records in each package. Highlights:
* Groups: `POST /groups {name, description, inviteUserIds}`; invites via `POST /groups/{id}/invites`; `GET /groups/invites`; accept/decline; roles OWNER/ADMIN/MEMBER; `onlyAdminsPost/onlyAdminsInvite`.
* Calls: `POST /calls {calleeId, media}` → `RINGING|ENDED(BUSY)`; `/accept /decline /connected /end`; `POST /calls/{id}/signal {kind offer|answer|ice-candidate|screen-share|renegotiate|mute, payload ≤64 KiB}`; `GET /calls/ice-servers`; `GET /calls/history`.
* Transfers: `POST /transfers {recipientUserId|groupId, fileName, contentType, size, checksumSha256?}` → `PUT /transfers/{id}/content` (octet-stream, ≤25 MiB) → recipient `GET /transfers/{id}/content` → `POST /transfers/{id}/complete`.
* Status: `POST /status {contentType, ciphertext, audience CONTACTS|SELECTED|CONTACTS_EXCEPT, audienceUserIds, ttlSeconds≤86400}`; `GET /status/feed`; `GET /status/{id}` (records a view); `GET /status/mine` (viewers).
* Assistant: `POST /assistant/ask {text, timezone}` → `{status DONE|NEEDS_CONFIRMATION|NEEDS_CLARIFICATION|UNSUPPORTED|FAILED, action, message, data, confirmationId}`; `POST /assistant/confirm/{id}`.
* Payments: `POST /payments/upi/parse {uri}` → payee/amount for display + `normalizedUri` to hand to the UPI app. No payment state exists server-side.

## WebSocket (STOMP, `/ws`)
CONNECT headers: `Authorization: Bearer <jwt>` (rejected if revoked), optional `Origin` must be allow-listed.
SUBSCRIBE only `/user/queue/events`. Frame body: `{type, data, ts}` with `type` ∈
`message.new, message.receipt, group.event, call.incoming, call.accepted, call.answered-elsewhere, call.signal, call.ended, status.new, circle.event, list.changed, reminder.changed, reminder.due, policy.changed`.
SEND: `/app/presence/ping` (heartbeat), `/app/messages/ack` (AckRequest), `/app/calls/{callId}/signal` (Signal).
Limits: 128 KiB message, 2 MiB send buffer (slow consumers are disconnected), 5 connections per account, heartbeat 20 s.
Reconnect guidance for clients: exponential backoff 1 s → 30 s with full jitter; on connect, call `GET /messages/sync` until `hasMore=false`.
