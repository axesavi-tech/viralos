#!/usr/bin/env bash
# Applies every Kathavi migration to a throwaway Postgres and runs the SQL tests against it.
# Locally it starts its own server (needs Postgres 15+ binaries). In CI set DATABASE_URL to a postgres service instead.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SECRET="${VX_SERVER_SECRET:-test-server-secret}"
HASH="$(printf %s "$SECRET" | sha256sum | cut -d' ' -f1)"
OWNER_ID="9122ffcb-2717-4b7e-bdf4-99750e59b144" # the one platform admin allowed by 003_admin_lockdown.sql

cleanup() { :; }
if [ -z "${DATABASE_URL:-}" ]; then
  PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; PGBIN="${PGBIN:-$(dirname "$(command -v pg_ctl)")}"
  DIR="$(mktemp -d)"; chmod 777 "$DIR"; PORT="${PGPORT_TEST:-54329}"
  as_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
  as_pg "$PGBIN/initdb" -D "$DIR/data" -A trust -U postgres >/dev/null
  as_pg "$PGBIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" -w start >/dev/null
  cleanup() { as_pg "$PGBIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
  trap cleanup EXIT
  psql -h "$DIR" -p "$PORT" -U postgres -qc "create database kathavi_test" postgres
  export DATABASE_URL="postgresql://postgres@/kathavi_test?host=$DIR&port=$PORT"
fi
export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -f "$ROOT/tests/db/stub.sql"
"${PSQL[@]}" -c "insert into auth.users(id,email) values('$OWNER_ID','axesavi@gmail.com') on conflict do nothing"
for f in "$ROOT"/supabase/migrations/*.sql; do
  sed "s/__VX_SERVER_SECRET_SHA256__/$HASH/g" "$f" | "${PSQL[@]}" -f - >/dev/null
  echo "applied $(basename "$f")"
done
# re-applying the release migrations must be harmless (deploys run them again)
for f in "$ROOT"/supabase/migrations/00[4-9]_*.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
echo "re-applied release migrations"

fail=0
for t in "$ROOT"/tests/db/*.test.sql; do
  if PGOPTIONS="-c client_min_messages=notice" "${PSQL[@]}" -v secret="$SECRET" -v owner="$OWNER_ID" -f "$t" > /tmp/kathavi-dbtest.out 2>&1; then
    grep -oE 'NOTICE:  ok .*' /tmp/kathavi-dbtest.out | sed 's/^NOTICE:  ok /✓ /'
  else
    cat /tmp/kathavi-dbtest.out; echo "✗ $(basename "$t")"; fail=1
  fi
done
exit $fail
