#!/usr/bin/env bash
# Restore drill: prove a dump really restores. Restores a dump into a scratch
# database, compares every table with the live database (row count and a
# fingerprint of the content, so a swapped row is noticed too), and drops the
# scratch database again.
#
#   scripts/restore-drill.sh <dump-file> <database>      a local dump file
#   scripts/restore-drill.sh --latest <database>         the newest dump in R2
#
# Exit status 0 only if every table has the same rows. If the live
# database changed after the dump was taken, counts can differ legitimately:
# run the drill right after a backup, or read the DIFF lines with that in mind.
# (Demo accounts come and go all day, so the tables they touch can differ by a
# few rows.)
#
# Settings (same names as backup.sh): DB_CONTAINER, PG_USER, BACKUP_PREFIX,
# BACKUP_BUCKET, R2_ENDPOINT, DOCKER_BIN, AWS_BIN. SCRATCH_DB names the scratch
# database (default <database>_restore). The script refuses to touch it if it
# already exists, and never writes to the live database.
set -euo pipefail
umask 077

DB_CONTAINER="${DB_CONTAINER:-calendar-prod-db-1}"
PG_USER="${PG_USER:-calendar}"
BACKUP_PREFIX="${BACKUP_PREFIX:-calendar/postgres}"
DOCKER_BIN="${DOCKER_BIN:-docker}"
AWS_BIN="${AWS_BIN:-aws}"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}"

usage() {
  echo "usage: $0 <dump-file> <database> | --latest <database>" >&2
  exit 2
}

[ "$#" -eq 2 ] || usage

workdir="$(mktemp -d)"
scratch=""
log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
psql_in() { "$DOCKER_BIN" exec -i "$DB_CONTAINER" psql -U "$PG_USER" -v ON_ERROR_STOP=1 "$@"; }

cleanup() {
  if [ -n "$scratch" ]; then
    psql_in -d postgres -qc "drop database if exists \"$scratch\" with (force)" >/dev/null 2>&1 || true
    log "scratch database $scratch dropped"
  fi
  rm -rf "$workdir"
}
trap cleanup EXIT

if [ "$1" = "--latest" ]; then
  db="$2"
  : "${BACKUP_BUCKET:?BACKUP_BUCKET is not set}"
  : "${R2_ENDPOINT:?R2_ENDPOINT is not set}"
  # Dump names start with a UTC timestamp, so the last one in name order is the newest.
  key="$("$AWS_BIN" s3api list-objects-v2 --endpoint-url "$R2_ENDPOINT" --bucket "$BACKUP_BUCKET" \
    --prefix "$BACKUP_PREFIX/$db/" --query 'Contents[].Key' --output text | tr '\t' '\n' | sort | tail -n1)"
  if [ -z "$key" ] || [ "$key" = "None" ]; then
    log "ERROR: no dump found under $BACKUP_PREFIX/$db/"
    exit 1
  fi
  log "downloading s3://$BACKUP_BUCKET/$key"
  "$AWS_BIN" s3 cp "s3://$BACKUP_BUCKET/$key" "$workdir/dump" --endpoint-url "$R2_ENDPOINT" --only-show-errors
  dump="$workdir/dump"
else
  dump="$1"
  db="$2"
  [ -r "$dump" ] || {
    echo "cannot read $dump" >&2
    exit 2
  }
fi

# Database names go into SQL and into a path: plain identifiers only.
case "$db" in *[!a-z0-9_]* | "")
  echo "bad database name: $db" >&2
  exit 2
  ;;
esac

target="${SCRATCH_DB:-${db}_restore}"
case "$target" in *[!a-z0-9_]* | "")
  echo "bad scratch name: $target" >&2
  exit 2
  ;;
esac
if [ "$target" = "$db" ]; then
  echo "refusing: the scratch database must not be the live one" >&2
  exit 2
fi
exists="$(psql_in -d postgres -Atc "select 1 from pg_database where datname = '$target'")"
if [ -n "$exists" ]; then
  echo "refusing: database $target already exists (drop it yourself if it is a leftover)" >&2
  exit 2
fi

log "creating scratch database $target"
psql_in -d postgres -qc "create database \"$target\""
scratch="$target"

log "restoring the dump into $target"
"$DOCKER_BIN" exec -i "$DB_CONTAINER" pg_restore -U "$PG_USER" -d "$target" --no-owner --exit-on-error <"$dump"

tables="$(psql_in -d "$db" -Atc "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")"
mismatches=0
# Row count plus an md5 of every row's text form in a fixed order.
fingerprint() { # <database> <table>
  psql_in -d "$1" -Atc "select count(*) || ' ' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.\"$2\" t"
}
printf '%-32s %10s %10s\n' table live restored
for table in $tables; do
  live="$(fingerprint "$db" "$table")"
  restored="$(fingerprint "$target" "$table")"
  if [ "$live" = "$restored" ]; then
    printf '%-32s %10s %10s  ok\n' "$table" "${live%% *}" "${restored%% *}"
  else
    printf '%-32s %10s %10s  DIFF\n' "$table" "${live%% *}" "${restored%% *}"
    mismatches=$((mismatches + 1))
  fi
done

if [ "$mismatches" -gt 0 ]; then
  log "FAILED: $mismatches table(s) differ"
  exit 1
fi
log "restore drill passed: every table matches the live database"
