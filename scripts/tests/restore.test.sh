#!/usr/bin/env bash
# backup.sh, restore-drill.sh and restore.sh against a REAL Postgres (a throwaway
# container) holding the app's real schema. Only the bucket is pretend: a pretend
# `aws` keeps objects in a local folder. Needs docker; the container is removed
# on exit.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"

if ! docker info >/dev/null 2>&1; then
  echo "SKIP: docker is not available"
  exit 0
fi

# Same image as compose.prod.yml, so the test runs the server version used in production.
PG_IMAGE="$(grep -o 'postgres:[^ ]*@sha256:[0-9a-f]*' "$ROOT/compose.prod.yml" | head -n1)"
NAME="calclone-script-test-$$"
work="$(mktemp -d)"
cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1
  rm -rf "$work"
}
trap cleanup EXIT

# ── A real database with the real migrations applied ─────────────────────────
docker run -d --name "$NAME" -e POSTGRES_USER=calendar -e POSTGRES_PASSWORD=test -e POSTGRES_DB=calendar "$PG_IMAGE" >/dev/null || {
  echo "could not start the test database"
  exit 1
}
for _ in $(seq 1 60); do
  ready="$(docker logs "$NAME" 2>&1 | grep -c 'database system is ready to accept connections')"
  [ "$ready" -ge 2 ] && break
  sleep 1
done

psql_q() { docker exec -i "$NAME" psql -U calendar -d "${DB:-calendar}" -v ON_ERROR_STOP=1 -Atq "$@"; }

for f in "$ROOT"/apps/api/prisma/migrations/*/migration.sql; do
  psql_q <"$f" >/dev/null || {
    echo "migration failed: $f"
    exit 1
  }
done
# The table Prisma keeps its own history in (restore.sh checks it exists).
psql_q -c 'create table _prisma_migrations (id text primary key, migration_name text not null)' >/dev/null
psql_q -c "insert into \"User\"(id,email,name,\"updatedAt\") values ('u1','a@example.test','A',now()),('u2','b@example.test','B',now())" >/dev/null

users() { psql_q -c 'select string_agg(id, $$,$$ order by id) from "User"'; }
db_count() { DB=postgres psql_q -c "select count(*) from pg_database where datname like '$1'"; }

# ── A pretend bucket ─────────────────────────────────────────────────────────
mkdir -p "$work/bin" "$work/bucket"
cat >"$work/bin/aws" <<'SH'
#!/usr/bin/env bash
echo "aws $*" >>"$FAKE_BUCKET_LOG"
[ "${FAKE_AWS_FAIL:-0}" = 1 ] && exit 1
case "$1 $2" in
  "s3 cp")
    if [[ "$4" == s3://* ]]; then
      key="${4#s3://*/}"
      mkdir -p "$(dirname "$FAKE_BUCKET_DIR/$key")"
      cp "$3" "$FAKE_BUCKET_DIR/$key"
    else
      key="${3#s3://*/}"
      cp "$FAKE_BUCKET_DIR/$key" "$4"
    fi
    ;;
  "s3api list-objects-v2")
    prefix=""
    while [ $# -gt 0 ]; do
      [ "$1" = "--prefix" ] && prefix="$2"
      shift
    done
    keys="$(cd "$FAKE_BUCKET_DIR" && find . -type f -path "./$prefix*" | sed 's|^\./||' | sort | tr '\n' '\t' | sed 's/\t$//')"
    echo "${keys:-None}"
    ;;
esac
SH
chmod +x "$work/bin/aws"

export FAKE_BUCKET_DIR="$work/bucket" FAKE_BUCKET_LOG="$work/aws.log"
export AWS_BIN="$work/bin/aws" DB_CONTAINER="$NAME" PG_USER=calendar
export BACKUP_BUCKET=test-bucket R2_ENDPOINT=https://r2.example.invalid
export RESTORE_STOP_APP=0
: >"$FAKE_BUCKET_LOG"

echo "backup.sh"
out="$(bash "$ROOT/scripts/backup.sh" --dry-run 2>&1)"
assert_contains "dry run says what it would do" "$out" "would run"
assert_eq "dry run touched neither bucket nor database" "" "$(cat "$FAKE_BUCKET_LOG")"

out="$(bash "$ROOT/scripts/backup.sh" 2>&1)"
code=$?
assert_eq "backup succeeds" "0" "$code"
assert_contains "backup reports the upload" "$out" "ok: calendar -> calendar/postgres/calendar/"
n="$(find "$work/bucket/calendar/postgres/calendar" -name '*.dump' -size +1k | wc -l | tr -d ' ')"
assert_eq "one non-trivial dump is in the bucket" "1" "$n"

export FAKE_AWS_FAIL=1
out="$(bash "$ROOT/scripts/backup.sh" 2>&1)"
code=$?
unset FAKE_AWS_FAIL
assert_eq "a failed upload fails the backup" "1" "$code"
assert_contains "the failure is reported" "$out" "upload failed"

out="$(bash "$ROOT/scripts/restore.sh" --list 2>&1)"
assert_contains "restore --list shows the dump" "$out" "calendar/postgres/calendar/"

echo "restore-drill.sh"
out="$(bash "$ROOT/scripts/restore-drill.sh" --latest calendar 2>&1)"
code=$?
assert_eq "the drill passes on an unchanged database" "0" "$code"
assert_contains "the drill compares the User table" "$out" "User"
assert_eq "the scratch database is gone" "0" "$(db_count calendar_restore)"

psql_q -c "delete from \"User\" where id = 'u1'" >/dev/null
psql_q -c "insert into \"User\"(id,email,name,\"updatedAt\") values ('u3','c@example.test','C',now())" >/dev/null
out="$(bash "$ROOT/scripts/restore-drill.sh" --latest calendar 2>&1)"
code=$?
assert_eq "the drill fails when the live data differs" "1" "$code"
assert_contains "the drill marks the table that differs" "$out" "DIFF"
assert_eq "the scratch database is gone after a failure too" "0" "$(db_count calendar_restore)"

echo "restore.sh"
assert_eq "live data before restore" "u2,u3" "$(users)"
out="$(bash "$ROOT/scripts/restore.sh" --latest 2>&1)"
code=$?
assert_eq "without --yes it only shows the plan" "0" "$code"
assert_contains "the plan is printed" "$out" "PLAN"
assert_eq "without --yes nothing changed" "u2,u3" "$(users)"
assert_eq "without --yes no new database was made" "0" "$(db_count calendar_new)"

out="$(bash "$ROOT/scripts/restore.sh" --latest --yes 2>&1)"
code=$?
assert_eq "restore succeeds" "0" "$code"
assert_eq "the deleted user is back and the newer one is gone" "u1,u2" "$(users)"
assert_eq "the previous database is kept under another name" "1" "$(db_count 'calendar\_broken\_%')"
broken="$(DB=postgres psql_q -c "select datname from pg_database where datname like 'calendar\\_broken\\_%'")"
assert_eq "the kept database still has the newer data" "u2,u3" "$(DB="$broken" psql_q -c 'select string_agg(id, $$,$$ order by id) from "User"')"
assert_eq "no half-built database is left" "0" "$(db_count calendar_new)"
assert_contains "it says how to drop the kept database" "$out" "DROP DATABASE $broken"

echo "restore.sh: bad input never touches the live database"
echo "this is not a dump" >"$work/garbage.dump"
out="$(bash "$ROOT/scripts/restore.sh" "$work/garbage.dump" --yes 2>&1)"
code=$?
assert_eq "an unreadable dump is refused" "1" "$code"
assert_eq "live data unchanged after a garbage dump" "u1,u2" "$(users)"
assert_eq "no half-built database after a garbage dump" "0" "$(db_count calendar_new)"

DB=postgres psql_q -c 'create database other' >/dev/null
DB=other psql_q -c 'create table unrelated (id int)' >/dev/null
docker exec "$NAME" pg_dump -U calendar -Fc other >"$work/other.dump"
out="$(bash "$ROOT/scripts/restore.sh" "$work/other.dump" --yes 2>&1)"
code=$?
assert_eq "a dump of some other database is refused" "1" "$code"
assert_contains "the message says why" "$out" "does not look like the calendar database"
assert_eq "live data unchanged after the wrong dump" "u1,u2" "$(users)"
assert_eq "the half-built database was dropped" "0" "$(db_count calendar_new)"

finish
