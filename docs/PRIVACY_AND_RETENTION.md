# Privacy and retention

ExiWave's server is a transport and coordination provider. This is the complete inventory of
server-side data, why it exists, how long it lives and how it is removed.

| Table | Purpose | Personal data | Retention | Deletion |
|---|---|---|---|---|
| app_user | account identity | phone HMAC (not the number), display name, about, region | account lifetime | anonymised on purge (row kept for FK integrity) |
| otp_challenge | sign-in codes (hashed) | phone HMAC | until expiry (5 min) + 1 h | retention job |
| device | registered devices, push token, public key bundle | device name, push token | until revoked | revoked → token/keys cleared; purge deletes |
| auth_session | refresh-token hashes, rotation families | — | 30 d after expiry/revocation | retention job |
| contact, user_block | relationships | user ids, alias | account lifetime | purge |
| communication_policy, policy_* | privacy settings | user ids in rules | account lifetime | purge |
| message_envelope, message_delivery | **opaque ciphertext in transit** | sender/recipient ids | until every device acknowledged PERSISTED/READ, max 7 d | ack → immediate delete; retention job expires |
| group_chat, group_member, group_invite | group metadata | names, member ids | group lifetime (soft-deleted) | purge removes memberships; empty groups deleted |
| circle, circle_member, circle_item | circle coordination (plaintext by product decision; titles/bodies ≤2 KB) | member ids, item text | circle lifetime | author's items soft-deleted on purge |
| call_session | signalling state + call log | participant ids, timings | 90 d after end | retention job; purge |
| push_outbox | push dispatch state | device id, ids in payload | 7 d | retention job |
| notification_preference | per-user toggles | — | account lifetime | purge |
| status_post, status_audience, status_view | ephemeral status ciphertext, audience, viewers | ids | 24 h max | retention job (cascade) |
| transfer_session, transfer_blob | temporary attachment relay (ciphertext) | ids, sanitized file name | until completed or 24 h; session rows 7 d after | retention job |
| shopping_list*, reminder | lists and reminder schedule (ADR-0005) | item text, reminder label | account lifetime; fired reminders 30 d | purge |
| assistant_confirmation | pending @exi actions | ids | 2 min | retention job |
| memory_setting, memory_entry | opt-in memory | user-written notes | while enabled | opt-out deletes; purge |
| backup_manifest | backup metadata (no content, no key) | checksum, size | last 50 | purge |
| abuse_report | reports | reporter/reported ids, note | operator review | reporter anonymised on purge |
| audit_event | security events (no content, no numbers) | user ids | 180 d | retention job; actor anonymised on purge |
| idempotency_record | replayed responses | user id, response JSON | 24 h | retention job |

Redis holds only ephemeral keys with TTLs: `sess:*` (45 s), `policy:*` (5 min), `presence:*` (60 s), `rl:*` (window).

**What is never stored:** plaintext message bodies, media, call audio/video, assistant conversation
history, backup files or keys, raw phone numbers, address books.

**Logs and metrics** contain ids, counts and error classes only. Audit metadata is capped at 1 KB and
holds reasons, not content. Metric tags are bounded enumerations (reason, type, outcome) — never user ids.

## Account deletion
`POST /users/me/delete` → state `DELETION_REQUESTED`, all sessions revoked, 30-day grace. Signing in
again cancels. After the grace period `AccountLifecycleService.purge` runs every domain's
`AccountDataEraser` in one transaction, revokes devices, anonymises audit and the user row, and
publishes `AccountStateChanged(DELETED)`. Operators can trigger an immediate purge via the internal API
(not exposed yet — add when a legal-request procedure exists).

## Export
`GET /users/me/export` returns account, devices, contacts, blocks, policy, groups, circles, lists,
reminders, memory and backup manifests as JSON. Message content is not included because the server
does not have it.
