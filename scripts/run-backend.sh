#!/usr/bin/env bash
# ExiWave backend runner (macOS/Linux/WSL). Loads .env.rds, builds if needed, runs against RDS.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env.rds ] || { echo ".env.rds not found (see docs/RDS_QUICKSTART.md)"; exit 1; }
set -a; . ./.env.rds; set +a
JAR=$(ls target/exiwave-backend-*.jar 2>/dev/null | head -1 || true)
if [ -z "$JAR" ]; then
  echo "Building the backend (first time)..."; ./mvnw -q -DskipTests package
  JAR=$(ls target/exiwave-backend-*.jar | head -1)
fi
echo "Starting ExiWave backend against RDS (Flyway migrates on first run)..."
exec java -Duser.timezone=UTC -jar "$JAR"
