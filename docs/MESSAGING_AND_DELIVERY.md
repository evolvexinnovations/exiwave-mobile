# Messaging and delivery semantics

## Lifecycle (per recipient device)
```
accepted by backend (envelope row) ──▶ QUEUED (delivery row)
   ▶ DELIVERED   device acknowledged receipt (socket or sync); transient, not durable
   ▶ PERSISTED   device confirmed durable local storage → server drops its ciphertext for that device
   ▶ READ        user read it (reported to sender only if the reader's readReceiptsEnabled)
   ▶ EXPIRED     retention elapsed before PERSISTED        ▶ DROPPED  device queue full or device revoked
```
The envelope row is deleted as soon as no delivery is QUEUED/DELIVERED, or at `expires_at`
(default 7 d, client may shorten to ≥60 s). "Delivered" is never reported on the strength of a
WebSocket write; only on the device's own ack.

## Idempotency and replay
`(senderId, clientMessageId)` is unique; a retried send returns the original result with
`duplicate=true`. Limitation: once an envelope has been fully acknowledged and deleted, the same
`clientMessageId` is accepted as new — clients should not reuse ids (UUIDs). `Idempotency-Key` on the
HTTP layer adds a 24 h replay cache on top.

## Ordering
Each envelope has a server-assigned monotonic `sequence`. A device receives a given sender's
envelopes in increasing sequence (sync is ordered by queue time, and a sender's rows are queued in
sequence order). There is **no global order** across senders or conversations.

## Offline, multi-device, failure cases
| Situation | Behaviour |
|---|---|
| recipient offline | rows wait in `message_delivery`; push (if policy allows) nudges the device; sync on reconnect |
| sender disconnects after POST returned | nothing changes: acceptance is durable (DB commit) |
| queue expires | delivery EXPIRED, envelope deleted; sender gets no receipt → client shows "not delivered"; sender-side retry is a new message |
| recipient device revoked | its pending deliveries DROPPED; other devices unaffected |
| recipient has several devices | one delivery row per active device; `deviceCiphertexts` lets the sender encrypt per device; sender's own other devices also get a copy |
| device queue full (5000 pending) | that device is skipped (`skippedDevices`), counted in `exiwave.messaging.dropped` |
| Redis unavailable | policy snapshot read from DB; rate limits fall back to per-instance; realtime cross-instance routing degrades to "offline" (push + sync still work) |
| DB unavailable | sends fail with 503 `DEPENDENCY_UNAVAILABLE`/500; nothing is acknowledged |
| consumer restart | no in-memory queues exist; nothing is lost |
| duplicate client retry | returns `duplicate=true` |
| sender retries after timeout | same clientMessageId → duplicate; different id → second message (client responsibility) |

## Size and rate limits
Envelope ≤ 64 KiB (attachments go through transfer sessions, ≤ 25 MiB). 600 sends/min per user,
1 200 key fetches/10 min, sync page ≤ 100.

## Encryption boundary
The server stores and relays bytes it cannot read, and offers key-bundle storage per device. The
client's cryptographic protocol is out of scope here; **no end-to-end encryption claim is made by
this repository** (ADR-0004). Receipts and group events are server-generated metadata.
