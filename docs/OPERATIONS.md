# Operations: dashboards and alerts

## Key metrics (Micrometer → Prometheus/CloudWatch)
* `http.server.requests` (rate, error rate, p50/p95/p99 by uri)
* `exiwave.auth.sign_in`, `exiwave.auth.otp_failed`, `exiwave.auth.refresh_reuse_detected`, `exiwave.auth.revocation_*_failures`
* `exiwave.policy.decision{channel,authorized,reason}`, `exiwave.policy.evaluate` (timer), `exiwave.policy.cache{result}`
* `exiwave.messaging.accepted|rejected|duplicate|dropped|expired|envelopes_deleted`
* `exiwave.realtime.connections` (gauge), `exiwave.realtime.frames{route}`, `exiwave.realtime.connect_rejected{reason}`
* `exiwave.calls.initiated|connected|outcome{reason}|setup_time|signals`
* `exiwave.push.enqueued|skipped|result{outcome}`
* `exiwave.ratelimit.denied|redis_failures`, `exiwave.retention.rows|failures{job}`, `exiwave.transfer.*`, `exiwave.abuse.*`
* JVM, Hikari (`hikaricp.connections.*`), Tomcat threads, Redis (Lettuce) metrics

## Suggested alerts
| Alert | Condition | Why |
|---|---|---|
| API error rate | 5xx > 2 % for 5 min | regression / dependency outage |
| Auth failures spike | `otp_failed` > 10× baseline | attack |
| Refresh reuse | any `refresh_reuse_detected` > 20/h | token theft wave or client bug |
| Policy denies spike | `decision{reason=RECIPIENT_UNAVAILABLE}` > 0 sustained | DB/Redis trouble causing fail-closed denies |
| Pool saturation | `hikaricp.connections.pending` > 0 for 2 min | DB bottleneck |
| Push failures | `push.result{outcome=exhausted}` > 5 % | provider outage / bad credentials |
| Retention failing | `retention.failures` > 0 | content not being deleted on time |
| Socket rejections | `connect_rejected{reason=quota}` spike | reconnect storm |
| RDS connections | > 80 % of max | scale pool/tasks |

Logs are JSON (ECS format) with `requestId` and `userId` MDC fields; never grep for message
content — there is none.
