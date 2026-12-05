#!/usr/bin/env bash
# Restore the live database from a dump. DESTRUCTIVE: after it runs, the live
# database holds the dump's data and everything written since is gone from it.
# (The previous database is kept under another name until you drop it.)
#
#   scripts/restore.sh --list                   dumps in R2, newest last
#   scripts/restore.sh <dump-file>              show the plan for a local dump; changes nothing
#   scripts/restore.sh --latest                 show the plan for the newest dump in R2; changes nothing
#   scripts/restore.sh [<dump-file>|--latest] --yes    do it
#
# With --yes it does, in this order:
#   1. fetches the dump (R2 for --latest) and checks that pg_restore can read it
#   2. stops the web and API containers, so nothing writes while it works
#   3. restores into a NEW database (<name>_new) and checks it holds the app's tables
#   4. swaps names in one step: live -> <name>_broken_<time>, new -> live
#   5. starts web and API again (the migrate step brings an older dump up to date)
# If step 1 or 3 fails the live database was never touched; the script restarts the
# app and exits non-zero.
#
# Settings (same names as backup.sh): DB_CONTAINER, PG_USER, BACKUP_PREFIX,
# BACKUP_BUCKET, R2_ENDPOINT, DOCKER_BIN, AWS_BIN. Also:
#   DB_NAME         live database name              (default calendar)
#   ENV_FILE        server-side settings file       (default /etc/calendar/calendar.env)
#   APP_TAG         image tag to start afterwards   (default: the tag running now)
#   RESTORE_STOP_APP=0   do not stop or start the app (used by the automated test)
set -euo pipefail
umask 077

cd "$(dirname "${BASH_SOURCE[0]}")/.."

DB_CONTAINER="${DB_CONTAINER:-calendar-prod-db-1}"
API_CONTAINER="${API_CONTAINER:-calendar-prod-api-1}"
PG_USER="${PG_USER:-calendar}"
DB_NAME="${DB_NAME:-calendar}"
BACKUP_PREFIX="${BACKUP_PREFIX:-calendar/postgres}"
ENV_FILE="${ENV_FILE:-/etc/calendar/calendar.env}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
DOCKER_BIN="${DOCKER_BIN:-docker}"
AWS_BIN="${AWS_BIN:-aws}"
RESTORE_STOP_APP="${RESTORE_STOP_APP:-1}"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}
usage() {
  sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//' >&2
  exit 2
}
psql_in() { "$DOCKER_BIN" exec -i "$DB_CONTAINER" psql -U "$PG_USER" -v ON_ERROR_STOP=1 "$@"; }

case "$DB_NAME" in *[!a-z0-9_]* | "") die "bad DB_NAME: $DB_NAME" ;; esac

YES=0
LATEST=0
LIST=0
DUMP=""
for arg in "$@"; do
  case "$arg" in
    --yes) YES=1 ;;
    --latest) LATEST=1 ;;
    --list) LIST=1 ;;
    -h | --help) usage ;;
    -*) usage ;;
    *) DUMP="$arg" ;;
  esac
done

r2_keys() {
  : "${BACKUP_BUCKET:?BACKUP_BUCKET is not set}"
  : "${R2_ENDPOINT:?R2_ENDPOINT is not set}"
  # Dump names start with a UTC timestamp, so name order is age order.
  "$AWS_BIN" s3api list-objects-v2 --endpoint-url "$R2_ENDPOINT" --bucket "$BACKUP_BUCKET" \
    --prefix "$BACKUP_PREFIX/$DB_NAME/" --query 'Contents[].Key' --output text | tr '\t' '\n' | sort
}

if [ "$LIST" -eq 1 ]; then
  r2_keys
  exit 0
fi

if [ "$LATEST" -eq 0 ] && [ -z "$DUMP" ]; then usage; fi
if [ "$LATEST" -eq 1 ] && [ -n "$DUMP" ]; then usage; fi

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

compose() {
  APP_TAG="${APP_TAG:-local}" "$DOCKER_BIN" compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

# Which tag to start afterwards: the one running now, unless APP_TAG says otherwise.
if [ -z "${APP_TAG:-}" ] && [ "$RESTORE_STOP_APP" = "1" ]; then
  running_image="$("$DOCKER_BIN" inspect --format '{{.Config.Image}}' "$API_CONTAINER" 2>/dev/null || true)"
  [ -n "$running_image" ] && APP_TAG="${running_image##*:}"
fi

# ── Step 1: get the dump and check it ────────────────────────────────────────
if [ "$LATEST" -eq 1 ]; then
  key="$(r2_keys | tail -n1)"
  { [ -n "$key" ] && [ "$key" != "None" ]; } || die "no dump found under $BACKUP_PREFIX/$DB_NAME/"
  source_desc="s3://$BACKUP_BUCKET/$key"
else
  [ -r "$DUMP" ] || die "cannot read $DUMP"
  source_desc="$DUMP"
fi

if [ "$YES" -ne 1 ]; then
  echo "PLAN (nothing has been changed). To do it, add --yes."
  echo "  dump:      $source_desc"
  echo "  stop:      web and api containers$([ "$RESTORE_STOP_APP" = "1" ] || echo ' (skipped: RESTORE_STOP_APP=0)')"
  echo "  restore:   into a new database ${DB_NAME}_new, then check it"
  echo "  swap:      $DB_NAME -> ${DB_NAME}_broken_<time>, ${DB_NAME}_new -> $DB_NAME"
  echo "  start:     web and api again (tag ${APP_TAG:-<running tag>})"
  exit 0
fi

if [ "$LATEST" -eq 1 ]; then
  log "downloading $source_desc"
  "$AWS_BIN" s3 cp "$source_desc" "$workdir/dump" --endpoint-url "$R2_ENDPOINT" --only-show-errors
  DUMP="$workdir/dump"
fi
[ -s "$DUMP" ] || die "the dump is empty"
"$DOCKER_BIN" exec -i "$DB_CONTAINER" pg_restore --list <"$DUMP" >/dev/null || die "pg_restore cannot read the dump; nothing was changed"

new_db="${DB_NAME}_new"
exists="$(psql_in -d postgres -Atc "select 1 from pg_database where datname = '$new_db'")"
[ -z "$exists" ] || die "database $new_db already exists (a leftover? drop it yourself: DROP DATABASE $new_db)"

# ── Step 2: stop the app ─────────────────────────────────────────────────────
app_stopped=0
restart_app() {
  if [ "$app_stopped" -eq 1 ] && [ "$RESTORE_STOP_APP" = "1" ]; then
    log "starting web and api"
    compose up -d --no-build web api
    app_stopped=0
  fi
}
if [ "$RESTORE_STOP_APP" = "1" ]; then
  log "stopping web and api"
  compose stop web api
  app_stopped=1
fi

# ── Step 3: restore into the new database and check it ───────────────────────
failed_restore() {
  psql_in -d postgres -qc "drop database if exists \"$new_db\" with (force)" >/dev/null 2>&1 || true
  restart_app || true
  die "$1; the live database was not touched"
}

log "creating $new_db"
psql_in -d postgres -qc "create database \"$new_db\"" || failed_restore "could not create $new_db"
log "restoring the dump into $new_db"
"$DOCKER_BIN" exec -i "$DB_CONTAINER" pg_restore -U "$PG_USER" -d "$new_db" --no-owner --exit-on-error <"$DUMP" ||
  failed_restore "the restore failed"
has_tables="$(psql_in -d "$new_db" -Atc "select (to_regclass('public.\"User\"') is not null and to_regclass('public._prisma_migrations') is not null)")"
[ "$has_tables" = "t" ] || failed_restore "the restored database does not look like the calendar database"

# ── Step 4: swap ─────────────────────────────────────────────────────────────
broken="${DB_NAME}_broken_$(date -u +%Y%m%d%H%M%S)"
log "swapping: $DB_NAME -> $broken, $new_db -> $DB_NAME"
psql_in -d postgres -q --single-transaction >/dev/null <<SQL ||
select pg_terminate_backend(pid) from pg_stat_activity where datname = '$DB_NAME' and pid <> pg_backend_pid();
alter database "$DB_NAME" rename to "$broken";
alter database "$new_db" rename to "$DB_NAME";
SQL
  failed_restore "the swap failed"

# ── Step 5: start the app ────────────────────────────────────────────────────
restart_app
log "restore finished. The previous database is kept as $broken."
log "Check the site; when you are sure, drop it:  docker exec $DB_CONTAINER psql -U $PG_USER -d postgres -c 'DROP DATABASE $broken'"
