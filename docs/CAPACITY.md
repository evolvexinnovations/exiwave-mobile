# Capacity, performance assumptions and load-test plan

**Nothing below is a measured capacity claim.** No load test has been run yet. These are the
assumptions the design was made under and the plan to verify them.

## Design assumptions (unmeasured)
* Policy evaluation: 2–4 indexed reads (policy snapshot from Redis most of the time; contact/block
  existence queries) — target p99 < 10 ms with cache hit.
* Message send: 1 envelope insert + N delivery inserts (N = recipient devices) + per-device pending count;
  target p99 < 50 ms for N ≤ 3.
* WebSocket: ~10–20 KB heap per idle connection in Tomcat; with 2 GB tasks a few tens of thousands of
  idle sockets per task before CPU becomes the limit on fan-out.
* Postgres connections: 10 per task; 10 tasks → 100 connections on `db.t4g.medium` (max ~400).
* Redis: small keys with TTL; pub/sub fan-out volume = frames to remote sockets only.

## Limits by owner
| Limit | Kind | Value |
|---|---|---|
| envelope size / pending per device / retention | application | 64 KiB / 5000 / 7 d |
| sends per user | application | 600/min |
| connections per account | application | 5 |
| transfer size | application | 25 MiB |
| HTTP threads per task | application | 200 |
| RDS connections | database | instance-class dependent |
| ALB new connections, WebSocket idle | AWS | 120 s idle timeout configured |
| Expo push | provider | 600 notifications/s recommended batch limits (100 per request) |
| TURN bandwidth | infrastructure | sized separately |

## Load-test plan (next step before any user-count claim)
Tooling: k6 (HTTP + WebSocket) against a staging stack identical in instance classes to production.
1. **Sign-in storm**: 500 OTP verifies/min → expect 429s only from per-IP limits, DB CPU < 60 %.
2. **Messaging throughput**: 1 000 senders × 1 msg/s to 1 recipient device each for 10 min; measure
   accept p99, delivery-row growth, retention job keep-up, Redis pub/sub rate.
3. **WebSocket concurrency**: ramp to 20 000 idle sockets per task, then 1 frame/s to 10 % of them;
   watch heap, outbound channel queue (`configureClientOutboundChannel` capacity 5 000), send-buffer
   disconnects.
4. **Reconnect storm**: kill one of three tasks with 20 000 sockets; measure reconnect spread and
   CONNECT rejections (quota), presence convergence time (< 60 s TTL).
5. **Policy latency**: 5 000 `GET /privacy/check`/s with Redis up, then with Redis down (DB fallback).
6. **Call setup**: 200 concurrent initiate/accept/signal loops; measure `exiwave.calls.setup_time`.
7. **Database saturation**: run (2) with pool max lowered to 5 to find the knee; verify Hikari
   timeouts surface as 503, not thread exhaustion.
8. **Queue backpressure**: fill one device queue to 5 000 and verify drops are counted and other devices unaffected.

Exit criteria for the first production cohort: p99 send < 200 ms, p99 policy check < 30 ms, zero
lost acknowledged envelopes, retention jobs steady-state, CPU < 60 % at 2× expected load.

## Scaling levers
CPU target-tracking on the ECS service (60 %); RDS vertical + read replicas later for read-heavy
contact/profile queries; ElastiCache node size; split realtime into its own service when socket memory
dominates (the `realtime` package and Redis routing are already the seam).
