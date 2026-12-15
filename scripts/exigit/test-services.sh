#!/bin/sh
# The integration tests' PostgreSQL and Valkey, inside this ExiGit job's own VM (ExiGit jobs have
# no service containers). Both listen on 127.0.0.1 only, in a VM nothing else can reach, and are
# thrown away with the VM when the job ends; `stop` stops them explicitly before that.
#
# Pinned to what the job image carries: PostgreSQL 18 and Valkey 9, checked below, so a job image
# with other major versions fails here rather than testing against something unannounced.
#
#   sh scripts/exigit/test-services.sh start | stop
set -eu

STATE="$PWD/.git/exigit-test-services"
PGDATA="$STATE/pg"
SOCK="$STATE/sock"
PG_MAJOR=18
VALKEY_MAJOR=9
# The test credentials are the same literals GitHub's service container used: not secrets, and
# reachable only from inside this VM.
DB=exiwave_test
DB_USER=exiwave
DB_PASSWORD=exiwave

export PATH="/usr/libexec/postgresql$PG_MAJOR:$PATH"

start() {
  mkdir -p "$STATE" "$SOCK"
  version=$(postgres --version | sed -n 's/.* \([0-9][0-9]*\)\..*/\1/p')
  [ "$version" = "$PG_MAJOR" ] || { echo "PostgreSQL $PG_MAJOR is not in the job image (found: $(postgres --version))"; exit 1; }
  vversion=$(valkey-server --version | sed -n 's/.*v=\([0-9][0-9]*\)\..*/\1/p')
  [ "$vversion" = "$VALKEY_MAJOR" ] || { echo "Valkey $VALKEY_MAJOR is not in the job image (found: $(valkey-server --version))"; exit 1; }

  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    printf '%s\n' "$DB_PASSWORD" > "$STATE/pwfile"
    initdb -D "$PGDATA" -U postgres --pwfile="$STATE/pwfile" --auth-local=trust --auth-host=scram-sha-256 \
      --encoding=UTF8 --locale=C > "$STATE/initdb.log" 2>&1 || { cat "$STATE/initdb.log"; exit 1; }
    rm -f "$STATE/pwfile"
    cat >> "$PGDATA/postgresql.conf" <<CONF
listen_addresses = '127.0.0.1'
unix_socket_directories = '$SOCK'
dynamic_shared_memory_type = mmap
shared_buffers = 128MB
fsync = off
synchronous_commit = off
full_page_writes = off
CONF
  fi
  pg_ctl -D "$PGDATA" -l "$STATE/postgres.log" -w -t 60 start > /dev/null || { tail -40 "$STATE/postgres.log"; exit 1; }
  # Health check, as GitHub's --health-cmd "pg_isready -U exiwave" did.
  i=0
  until pg_isready -q -h 127.0.0.1 -p 5432; do
    i=$((i + 1)); [ "$i" -lt 20 ] || { echo "PostgreSQL did not become ready"; tail -40 "$STATE/postgres.log"; exit 1; }
    sleep 1
  done
  PGPASSWORD=$DB_PASSWORD psql -X -q -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres -d postgres <<SQL
CREATE ROLE $DB_USER WITH LOGIN PASSWORD '$DB_PASSWORD';
CREATE DATABASE $DB OWNER $DB_USER;
SQL

  valkey-server --bind 127.0.0.1 --port 6379 --save '' --appendonly no --daemonize yes \
    --logfile "$STATE/valkey.log" --dir "$STATE"
  i=0
  until valkey-cli -h 127.0.0.1 -p 6379 ping 2>/dev/null | grep -q PONG; do
    i=$((i + 1)); [ "$i" -lt 30 ] || { echo "Valkey did not become ready"; tail -20 "$STATE/valkey.log"; exit 1; }
    sleep 1
  done

  echo "$(postgres --version) on 127.0.0.1:5432, database $DB owned by $DB_USER"
  echo "valkey $(valkey-server --version | sed -n 's/.*v=\([^ ]*\).*/\1/p') on 127.0.0.1:6379"
}

stop() {
  valkey-cli -h 127.0.0.1 -p 6379 shutdown nosave > /dev/null 2>&1 || true
  [ -f "$PGDATA/PG_VERSION" ] && pg_ctl -D "$PGDATA" -m fast -w stop > /dev/null 2>&1 || true
  rm -rf "$STATE"
  echo "test services stopped and their data removed"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  *) echo "usage: test-services.sh start|stop"; exit 2 ;;
esac
