# Performance and reliability test report

QA pass of 9 November 2026.

## Test environment

- One 4-core cloud container runs everything: the backend jar, PostgreSQL 16, Redis 7 and the load generators.
- DB pool = 10, the production value (`EXIWAVE_DB_POOL_MAX=10` in `infra/terraform/main.tf`).
- The absolute numbers are therefore pessimistic, because the load generator competes for the same CPU. The before/after comparisons are like-for-like.

**Scripts** (in `/tmp/claude-0` on the test machine; ask to have them committed under `qa/`):

| Script | What it does |
|---|---|
| `perf-direct.cjs N M` | N senders × M E2E 1:1 messages, all at once |
| `perf-login.cjs N` | N people request and verify an OTP at the same moment |
| `perf-groups.cjs N` | N owners create a group with 3 invited contacts at the same moment |
| `biz-e2e/perf-messaging.cjs` | Business Messaging API: 20 opted-in customers × 10 messages, 20 in flight, plus idempotency, cap and race checks |
| `biz-e2e/latency.cjs` | 50 API-triggered workflow runs, 10 at a time |
| `ConcurrencyIT` (new, in the repo) | 64 sign-ups, 32 sends and 32 group creations at once. Runs on every `mvn verify -Pit` |

## 1. Concurrency: the main finding

All three failures had one root cause: a request held its DB connection and then needed a second one. That happened through a nested `REQUIRES_NEW` audit write or an `AFTER_COMMIT + REQUIRES_NEW` listener. With pool = 10, about 10 such requests at once deadlock the pool until the 5 s connection timeout. Fixes: BUGS_IDENTIFIED_AND_FIXED.md, QA-01 to QA-04.

| Scenario | Before (HTTP 200 / total, p50, p95) | After (HTTP 200 / total, p50, p95) |
|---|---|---|
| 30 senders × 5 messages | 53 / 150 (35 %), 5,090 ms, 5,196 ms | **150 / 150**, 275 ms, 528 ms |
| 100 senders × 5 messages | not run (already failing at 30) | **500 / 500**, 437–641 ms, 943–1,269 ms, 108–144 msg/s |
| 60 people signing in at once | 12 / 60 (20 %), 5,263 ms, 10,242 ms | **60 / 60**, 1,334 ms, 1,642 ms |
| 150 people signing in at once | not run | **150 / 150**, 1,730 ms, 2,316 ms |
| 40 owners creating groups at once | 10 / 40 (25 %), 5,144 ms, 30,404 ms | **40 / 40**, 1,491 ms, 2,308 ms |
| 100 owners creating groups at once | not run | **100 / 100**, 2,295 ms, 3,915 ms |
| Business API: 200 messages, 20 in flight | 91 / 200 (46 %), 5,106 ms, 10,105 ms | **200 / 200**, 253 ms, 431 ms, 60 msg/s |

**Regression guard:** `ConcurrencyIT` fails on the old code ("Response status expected:<200> but was:<500>") and passes on the fixed code (22 s).

### Thousands at once (same 2-vCPU test machine, one backend, pool 10)

| Scenario | Result |
|---|---|
| 1,000 messages at once (500 senders × 2) | **1,000 / 1,000**, p50 1.4 s, p95 2.7 s, ~164 msg/s |
| 1,000 people signing in in the same second | 995 / 1,000 without retry; the 5 got 503 "busy" (QA-16). **1,000 / 1,000 with the apps' retry**, p95 7.6 s |
| 1,000 owners creating groups in the same second (each with 3 invitees) | 429 OK, 571 × 503 "busy, retry". This is the heaviest action, so a single backend is saturated |

**What this means for production:** Terraform runs 2 tasks of 1 vCPU, autoscaling to 10 at 60 % CPU, with db.t4g.medium.
- Ordinary use by thousands of people (messages and sign-ins spread over seconds and minutes) is well within capacity.
- A spike of 1,000 heavy actions in one second is absorbed by the 503 + retry and by autoscaling. Autoscaling takes minutes, not seconds.
- For planned big events, raise `min_count` beforehand.
- Long-term, consider a bigger DB pool per task: each task now uses up to 12 connections, and db.t4g.medium allows about 400.

**What remains:** sign-in and group latency at 100+ simultaneous requests is pool-bound queuing, not failure. If real traffic reaches that level, raise `EXIWAVE_DB_POOL_MAX`, or add tasks within the RDS connection budget. Remember that each task now opens up to 2 extra connections for audit writes.

## 2. Latency of everyday operations (single user, local)

| Operation | Result |
|---|---|
| API-triggered workflow run (50 runs, 10 at a time) | accept p50 222 ms / p95 345 ms; finished p50 3.2 s / p95 5.7 s (the engine polls); 50 / 50 succeeded |
| Console sections, first load after sign-in (e2e-sections) | 15–774 ms per section; Dashboard 774 ms, Workflows 578 ms, Conversations 598 ms |
| Builder with 292 steps (e2e-bigcanvas) | opens in 888 ms, all 292 nodes drawn, scroll + drag 3.9 s, no page errors |
| 10-option menu with 20 steps behind each (BigWorkflowPerformanceIT) | create < 5 s, plan < 2 s, p95 < 5 s (asserted); 500 steps is the enforced limit; a long chain without a pause stops safely |

## 3. Front-end bundle sizes (production build)

| Bundle | Size | gzip |
|---|---|---|
| Console main chunk (`ConnectApp`) | 436 KB | 131 KB |
| Console shell | 141 KB | 45 KB |
| Messenger main chunk | 458 KB | 142 KB |
| Messenger LiveKit chunk (loaded only for calls) | 568 KB | 148 KB |

The LiveKit code is already split out of the first load. No change recommended for this release.

## 4. Reliability checks

| Check | Result |
|---|---|
| Idempotency: same key repeated → same message, one row | PASS |
| Idempotency: same key, 5 calls in parallel → 1 message | FIXED (QA-04) |
| Daily caps return 429 with a plain message | PASS |
| Webhook delivery: async on its own 2-thread pool, 3 attempts (waits 2 s, then 10 s) | Delivery and signature PASS (BusinessMessagingIT); the retry timing was read from the code, not tested |
| Push enqueue moved off the request thread; bounded pool (4–16 threads, queue 1,000, caller-runs when full) | PASS (full suite) |

## 5. Not measured

- **Real network conditions** (3G, packet loss) and call quality: needs devices and a TURN/LiveKit setup.
- **Production capacity:** no load testing against production is allowed.
- **Long soak tests (hours):** not run in this pass.
