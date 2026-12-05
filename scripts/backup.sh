#!/usr/bin/env bash
# Nightly backup: dump the database with pg_dump (custom format) and upload the
# dump to a private Cloudflare R2 bucket over its S3-compatible API.
#
#   scripts/backup.sh            dump and upload
#   scripts/backup.sh --dry-run  print what would be dumped and uploaded, touch nothing
#
# Settings come from the environment (on the server: a root-only file loaded by
# the systemd unit, see docs/runbooks/backup.md). Nothing secret is in this file.
#
#   BACKUP_BUCKET   R2 bucket name (required unless --dry-run)
#   R2_ENDPOINT     https://<ACCOUNT_ID>.r2.cloudflarestorage.com (required unless --dry-run)
#   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, or AWS_SHARED_CREDENTIALS_FILE
#                   the R2 token, scoped to this one bucket (Object Read & Write)
#   DB_CONTAINER    the Postgres container      (default calendar-prod-db-1)
#   DATABASES       space-separated databases   (default "calendar")
#   PG_USER         superuser in the container  (default calendar)
#   BACKUP_PREFIX   key prefix in the bucket    (default calendar/postgres)
#   BACKUP_HEARTBEAT_URL  optional: fetched after a fully successful run, for an
#                   external "did the backup run" monitor
#   DOCKER_BIN, AWS_BIN, CURL_BIN  the commands to run (defaults docker, aws, curl; tests swap them)
#
# pg_dump runs INSIDE the container, as the container's own superuser over the
# local socket, so no database password is ever on a command line or in this
# script's environment. The dumps hold personal data (email addresses, events):
# they are written with mode 0600 into a private temp directory that is removed
# on exit, and the bucket must stay private. Old dumps are removed by an R2
# lifecycle rule (docs/runbooks/backup.md), not by this script.
set -euo pipefail
umask 077

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help)
      sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

DB_CONTAINER="${DB_CONTAINER:-calendar-prod-db-1}"
DATABASES="${DATABASES:-calendar}"
PG_USER="${PG_USER:-calendar}"
BACKUP_PREFIX="${BACKUP_PREFIX:-calendar/postgres}"
DOCKER_BIN="${DOCKER_BIN:-docker}"
AWS_BIN="${AWS_BIN:-aws}"
CURL_BIN="${CURL_BIN:-curl}"

# R2 ignores the region, but the AWS CLI insists on one.
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

if [ "$DRY_RUN" -eq 0 ]; then
  : "${BACKUP_BUCKET:?BACKUP_BUCKET is not set}"
  : "${R2_ENDPOINT:?R2_ENDPOINT is not set}"
fi

stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
failures=0

if [ "$DRY_RUN" -eq 1 ]; then
  for db in $DATABASES; do
    log "[dry-run] would run: $DOCKER_BIN exec $DB_CONTAINER pg_dump -U $PG_USER -Fc $db"
    log "[dry-run] would upload to: s3://${BACKUP_BUCKET:-<BACKUP_BUCKET>}/$BACKUP_PREFIX/$db/$stamp.dump"
  done
  log "[dry-run] nothing was dumped or uploaded"
  exit 0
fi

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

for db in $DATABASES; do
  # Names go into a file path and a bucket key: plain identifiers only.
  case "$db" in *[!a-z0-9_]* | "")
    log "ERROR: bad database name: $db"
    failures=$((failures + 1))
    continue
    ;;
  esac

  file="$workdir/$db.dump"
  key="$BACKUP_PREFIX/$db/$stamp.dump"

  log "dumping $db"
  if ! "$DOCKER_BIN" exec "$DB_CONTAINER" pg_dump -U "$PG_USER" -Fc "$db" >"$file"; then
    log "ERROR: pg_dump failed for $db"
    failures=$((failures + 1))
    continue
  fi

  # A dump that cannot be listed is not a backup. pg_restore --list reads the
  # archive's table of contents without restoring anything.
  if [ ! -s "$file" ] || ! "$DOCKER_BIN" exec -i "$DB_CONTAINER" pg_restore --list <"$file" >/dev/null; then
    log "ERROR: the dump of $db is empty or unreadable"
    failures=$((failures + 1))
    continue
  fi

  size="$(wc -c <"$file" | tr -d ' ')"
  log "uploading $db ($size bytes) to s3://$BACKUP_BUCKET/$key"
  if ! "$AWS_BIN" s3 cp "$file" "s3://$BACKUP_BUCKET/$key" --endpoint-url "$R2_ENDPOINT" --only-show-errors; then
    log "ERROR: upload failed for $db"
    failures=$((failures + 1))
    continue
  fi
  log "ok: $db -> $key"
done

if [ "$failures" -gt 0 ]; then
  log "FAILED: $failures database(s) were not backed up"
  exit 1
fi

if [ -n "${BACKUP_HEARTBEAT_URL:-}" ]; then
  "$CURL_BIN" -fsS --max-time 10 --retry 2 "$BACKUP_HEARTBEAT_URL" >/dev/null 2>&1 || log "warning: the heartbeat request failed (the backup itself is fine)"
fi
log "backup finished"
