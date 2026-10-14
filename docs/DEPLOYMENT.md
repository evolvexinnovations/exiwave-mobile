# Deployment guide

## Environment variables
| Variable | Purpose | Required |
|---|---|---|
| `SPRING_PROFILES_ACTIVE` | `dev` / `prod` | yes |
| `EXIWAVE_DB_URL`, `EXIWAVE_DB_USERNAME`, `EXIWAVE_DB_PASSWORD`, `EXIWAVE_DB_POOL_MAX` | RDS PostgreSQL; pool ≤ 10 per task (RDS connection limit ÷ max tasks) | yes |
| `EXIWAVE_REDIS_HOST/PORT/PASSWORD/SSL` | ElastiCache | yes |
| `EXIWAVE_JWT_SECRET` (≥32 bytes), `EXIWAVE_HASH_PEPPER` (≥16), `EXIWAVE_INTERNAL_API_TOKEN` | secrets | yes |
| `EXIWAVE_ALLOWED_ORIGINS` | CORS + WebSocket origin allow-list | yes |
| `EXIWAVE_SMS_PROVIDER` | `none` / `log-metadata` (dev only) / future adapter | prod needs a real adapter |
| `EXIWAVE_PUSH_PROVIDER`, `EXPO_PUSH_ACCESS_TOKEN` | `expo` in prod | for pushes |
| `EXIWAVE_TURN_URIS`, `EXIWAVE_TURN_SECRET`, `EXIWAVE_STUN_URIS` | ICE servers | for calls through NAT |
| `EXIWAVE_AI_PROVIDER` (+ `EXIWAVE_AI_BASE_URL/API_KEY/MODEL`) | `rules` (default) or `openai-compatible` | optional |
| `EXIWAVE_FLYWAY_AT_BOOT` | `false` in prod (migrations run by the migrate task) | |
| `EXIWAVE_LOG_FORMAT` | `ecs` for JSON logs | prod |
| `EXIWAVE_TRACE_SAMPLING`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | tracing | optional |
| `HOSTNAME` | used as realtime instance id (set by ECS) | |

## Order of operations (per release)
1. CI green on `main` (unit + integration tests, scans).
2. `Deploy (manual)` workflow → environment approval → image pushed to ECR with the git SHA tag.
3. **Migrate task** runs Flyway against RDS and must exit 0. Migrations are additive only
   (new tables/columns/indexes, nullable or defaulted) so the *running* version keeps working.
   Destructive changes (drop/rename) are two-release operations: stop using → drop next release.
4. ECS rolling update: min healthy 100 %, max 200 %, circuit breaker with automatic rollback,
   health-check grace 90 s, readiness = DB reachable (Redis is *not* a readiness condition).
5. Verification: `/actuator/health/readiness` 200, error-rate alarm quiet for 10 min, sign-in smoke
   test from a device.

## Rollback
* Application: `aws ecs update-service --task-definition <previous revision>`; the circuit breaker
  does this automatically on failed health checks.
* Database: forward-only. Each migration file documents its compensating change in a comment; because
  migrations are additive, the previous application version runs against the new schema.
* Secrets rotation: update the Secrets Manager value, force a new deployment (`--force-new-deployment`);
  JWT secret rotation signs everyone out (acceptable; refresh tokens are unaffected? No — access tokens
  only; refresh continues to work and issues new access tokens).

## Health checks
`/actuator/health/liveness` (container), `/actuator/health/readiness` (ALB target group). Prometheus
metrics at `/actuator/prometheus` are blocked at the public listener and scraped privately.

## Local
`docker compose up -d` + `SPRING_PROFILES_ACTIVE=dev ./mvnw spring-boot:run`; OTP `123456`.
