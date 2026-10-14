# Architecture

## Shape

A **modular monolith**: one Spring Boot deployable, one PostgreSQL database, one Redis. Domains are
Java packages with explicit boundaries:

* a domain exposes services and DTOs; other domains never touch its repositories;
* cross-domain *queries* go through small interfaces (`RelationshipQuery`, `GroupMembershipQuery`,
  `TokenRevocationCheck`);
* cross-domain *effects* are Spring application events (`DomainEvents.*`), consumed after commit
  (`RealtimeFrame`, `PushRequested`, `PolicyChanged`, `DeviceRevoked`, `AccountStateChanged`, `GroupEvent`);
* account deletion/export are plug-ins: every domain holding user data implements
  `AccountDataEraser` / `AccountDataExporter`.

Why not microservices now: nothing in the workload (identity, policy evaluation, metadata fan-out)
needs independent scaling yet, and splitting would force distributed transactions around the
policy → message → notification path. The boundaries above are the seams for a later split
(realtime/WebSocket handling and push dispatch are the first candidates — see `docs/CAPACITY.md`).

## Request path (message send)

```
client ──REST──▶ MessagingController ─▶ MessagingService
                                         │ CommunicationAuthorizationService (policy snapshot cache → DB)
                                         │ RelationshipQuery (contacts/blocks)
                                         ├─ message_envelope + message_delivery rows (tx)
                                         └─ after commit: RealtimeFrame → RealtimeRouter (local socket | Redis → other task)
                                                          PushRequested → NotificationService → push_outbox → dispatcher → Expo
```

Every path that can reach a person (REST send, WebSocket ack, group fan-out, call initiation,
transfer creation, group/circle invites, list sharing, key-bundle fetch, @exi actions) calls the
same `CommunicationAuthorizationService.authorize(sender, recipient, channel)`.

## Authoritative state

| Data | Owner | Store | Authoritative? |
|---|---|---|---|
| accounts, devices, sessions | identity | PostgreSQL | yes |
| contacts, blocks | contacts | PostgreSQL | yes |
| policy | privacy | PostgreSQL (Redis snapshot cache, 5 min TTL, evicted on change) | DB; cache is advisory and version-stamped |
| envelopes / deliveries | messaging | PostgreSQL (bounded, expiring) | yes, until acknowledged |
| presence, connection → instance map | realtime | Redis (TTL 60 s) | ephemeral signal only |
| rate-limit counters | common | Redis (local fallback) | ephemeral |
| push outbox | notifications | PostgreSQL | yes |
| call sessions | calls | PostgreSQL | yes |
| status, transfer blobs | status/transfer | PostgreSQL (expiring) | yes, until expiry |

No authoritative decision depends only on a cache: the policy cache is version-stamped and evicted
on every change; if Redis is unavailable the evaluator reads the database; if that also fails the
decision is **deny**.

## Multi-instance behaviour

* HTTP: stateless (JWT + per-request revocation check cached 45 s in Redis, DB fallback).
* WebSocket: each task keeps only *its own* sockets in memory. `presence:device:<id> → instanceId`
  in Redis tells any task where a device is connected; frames for remote sockets are published to
  `rt:inst:<instanceId>`. No broadcast to all instances.
* Background work (push dispatch, reminder firing) claims rows with `FOR UPDATE SKIP LOCKED`, so
  any number of tasks can run the same scheduler.
* Shutdown: `server.shutdown=graceful` (25 s) ≤ ALB deregistration delay (30 s); presence entries
  for the instance are dropped on `@PreDestroy`, so routing stops targeting it.

## Events and Kafka

Kafka is **not** introduced. The event volume is per-user fan-out of small metadata frames; Redis
pub/sub (at-most-once, for sockets that are open right now) plus PostgreSQL outbox tables (durable,
retried) cover the requirements without a third system. ADR-0003 records the criteria for adding it.
