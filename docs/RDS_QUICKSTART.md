# Run the ExiWave backend against Amazon RDS, and connect the app

The database integration is driven entirely by `.env.rds` (gitignored, holds live credentials).
Everything below was verified here: the same config boots the backend and, on an empty database,
Flyway creates all 38 tables; the mobile client's full API/realtime contract then passes (38/38).

## 1. One-time: make sure RDS accepts your connection

The backend connects to `exiwave-prod.cnook00i2qj5.ap-south-1.rds.amazonaws.com:5432`, database
`postgres`, user `postgres`, over TLS (`sslmode=require`). On the machine that will run the backend:

* the RDS security group must allow inbound 5432 from that machine's IP (or 0.0.0.0/0 while testing);
* the instance must be publicly accessible, or you run the backend inside the same VPC.

Quick check (needs the `psql` client, or use DBeaver/pgAdmin):
```
psql "host=exiwave-prod.cnook00i2qj5.ap-south-1.rds.amazonaws.com port=5432 dbname=postgres user=postgres sslmode=require"
```

## 2. Run the backend (applies the schema on first run)

```powershell
cd C:\Users\gowth\IdeaProjects\exiwave
powershell -ExecutionPolicy Bypass -File scripts\run-backend.ps1
```
(macOS/Linux/WSL: `./scripts/run-backend.sh`)

The first run builds the jar (downloads dependencies once), connects to RDS, runs Flyway to create
the schema, and serves on `http://localhost:8080`. Verify:
```
curl http://localhost:8080/actuator/health        # {"status":"UP",...}
```
Swagger UI: http://localhost:8080/swagger-ui

Redis is optional — without it, presence/rate-limits/policy-cache fall back to in-instance behaviour.
To run it locally: `docker run -p 6379:6379 redis:7-alpine` (or leave `EXIWAVE_REDIS_HOST` unset).

## 3. Point the mobile app at the backend

In `exiwave-mobile/.env` set `EXPO_PUBLIC_API_BASE_URL`:

| Where the app runs | Value |
|---|---|
| Android emulator on the same PC as the backend | `http://10.0.2.2:8080` (default) |
| iOS simulator on the same Mac | `http://localhost:8080` |
| A physical phone on the same Wi-Fi | `http://<your-PC-LAN-IP>:8080` (e.g. `http://192.168.1.20:8080`) |

For a physical phone also: open port 8080 in the PC firewall, and add the LAN origin to
`EXIWAVE_ALLOWED_ORIGINS` in `.env.rds` (e.g. `http://192.168.1.20:8080`). Then:
```
cd exiwave-mobile
npm install
npx expo start --dev-client      # calls need a dev build: npx expo run:android
```
Sign in with any phone number and the test code **123456** (set by `EXIWAVE_OTP_DEV_CODE`).

## 4. Before real production (important)

`.env.rds` is wired for quick integration testing. Harden before launch:
* Remove `EXIWAVE_OTP_DEV_CODE` and set a real `EXIWAVE_SMS_PROVIDER` (SNS/Twilio/MSG91) so codes are
  texted, not fixed.
* Run with the `prod` Spring profile and let the deploy pipeline run Flyway (see `docs/DEPLOYMENT.md`
  and `infra/terraform`), rather than Flyway-at-boot.
* Move `EXIWAVE_*` secrets and the DB password into AWS Secrets Manager; rotate the RDS password
  (it was shared in chat).
* Consider a dedicated database/schema instead of the shared `postgres` database.
