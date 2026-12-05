#!/usr/bin/env bash
# Build and start (or roll back) the production stack on the server.
#
#   sudo scripts/deploy.sh <tag>              snapshot the database, build the images as <tag>, start them
#   sudo scripts/deploy.sh --rollback <tag>   start images that were built earlier (no build)
#   add --dry-run to print the plan and run nothing
#
# <tag> names the release (letters, digits, dot, dash, underscore), usually the
# short git commit:  sudo scripts/deploy.sh "$(git rev-parse --short HEAD)"
# Old tags stay on the server as images, which is what makes a rollback one command.
#
# What a deploy does, in order:
#   1. checks the settings file (no placeholders left, strong secrets, private file)
#   2. takes a database snapshot (kept: the last KEEP_SNAPSHOTS) in SNAPSHOT_DIR
#   3. builds the api and web images one after the other
#   4. starts the stack; the one-shot `migrate` service applies migrations first,
#      and the API only starts if that succeeded
#   5. waits until the API reports this tag and the web app answers
#   6. if they never do, starts the previous tag again by itself and exits non-zero
#
# Database migrations only move forward: a rollback starts the old CODE against
# the new database. Keep each release's migrations compatible with the release
# before it (add columns and tables; do not drop or rename in the same release).
# The snapshot from step 2 is the way back if a migration itself was wrong; see
# docs/runbooks/restore.md.
#
# Settings (environment):
#   ENV_FILE        server-side settings file          (default /etc/calendar/calendar.env)
#   SNAPSHOT_DIR    pre-deploy snapshots               (default /var/backups/calendar)
#   KEEP_SNAPSHOTS  snapshots to keep                  (default 5)
#   KEEP_IMAGES     image tags to keep per service     (default 5)
#   HEALTH_TIMEOUT  seconds to wait for health         (default 120)
#   LOCK_FILE       stops two deploys at once          (default /var/lock/calendar-deploy.lock)
#   DOCKER_BIN, CURL_BIN   the commands to run         (default docker, curl; tests swap them)
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

DOCKER_BIN="${DOCKER_BIN:-docker}"
CURL_BIN="${CURL_BIN:-curl}"
ENV_FILE="${ENV_FILE:-/etc/calendar/calendar.env}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
SNAPSHOT_DIR="${SNAPSHOT_DIR:-/var/backups/calendar}"
KEEP_SNAPSHOTS="${KEEP_SNAPSHOTS:-5}"
KEEP_IMAGES="${KEEP_IMAGES:-5}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-120}"
LOCK_FILE="${LOCK_FILE:-/var/lock/calendar-deploy.lock}"
DB_CONTAINER="${DB_CONTAINER:-calendar-prod-db-1}"
API_CONTAINER="${API_CONTAINER:-calendar-prod-api-1}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

DRY_RUN=0
ROLLBACK=0
TAG=""
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --rollback) ROLLBACK=1 ;;
    -h | --help)
      sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      echo "unknown option: $arg" >&2
      exit 2
      ;;
    *) TAG="$arg" ;;
  esac
done

if ! [[ "$TAG" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
  echo "usage: $0 [--dry-run] [--rollback] <tag>   (tag: letters, digits, . _ -)" >&2
  exit 2
fi

# ── Settings file helpers (the file is parsed, never executed) ────────────────
env_get() {
  local line
  line="$(grep -E "^$1=" "$ENV_FILE" | tail -n1 || true)"
  line="${line#*=}"
  line="${line%\"}"
  line="${line#\"}"
  printf '%s' "$line"
}

check_env() {
  [ -r "$ENV_FILE" ] || die "cannot read $ENV_FILE (run as root; first-time setup is in docs/runbooks/server-setup.md)"

  local mode
  mode="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || stat -f '%Lp' "$ENV_FILE")"
  case "$mode" in
    *00) ;;
    *) die "$ENV_FILE is readable by other users (mode $mode); run: sudo chmod 600 $ENV_FILE" ;;
  esac

  local left
  left="$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=.*CHANGE_ME' "$ENV_FILE" | cut -d= -f1 | tr '\n' ' ' || true)"
  [ -z "$left" ] || die "placeholders left in $ENV_FILE for: $left"

  [[ "$(env_get PUBLIC_URL)" =~ ^https://[a-z0-9.-]+(:[0-9]+)?$ ]] || die "PUBLIC_URL must be https://<host> with no trailing slash"
  [[ "$(env_get POSTGRES_PASSWORD)" =~ ^[0-9a-fA-F]{24,}$ ]] || die "POSTGRES_PASSWORD must be at least 24 hex characters (openssl rand -hex 24)"
  local jwt
  jwt="$(env_get JWT_SECRET)"
  [ "${#jwt}" -ge 32 ] || die "JWT_SECRET must be at least 32 characters (openssl rand -hex 32)"
}

IMAGE_PREFIX_VALUE="calendar"
API_PORT_VALUE="3031"
WEB_PORT_VALUE="3030"

if [ -r "$ENV_FILE" ]; then
  IMAGE_PREFIX_VALUE="$(env_get IMAGE_PREFIX)"
  IMAGE_PREFIX_VALUE="${IMAGE_PREFIX_VALUE:-calendar}"
  API_PORT_VALUE="$(env_get API_PORT)"
  API_PORT_VALUE="${API_PORT_VALUE:-3031}"
  WEB_PORT_VALUE="$(env_get WEB_PORT)"
  WEB_PORT_VALUE="${WEB_PORT_VALUE:-3030}"
fi

compose() {
  APP_TAG="${COMPOSE_TAG:-$TAG}" "$DOCKER_BIN" compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

# ── Dry run: print the plan, run nothing ─────────────────────────────────────
if [ "$DRY_RUN" -eq 1 ]; then
  echo "[dry-run] check $ENV_FILE (no CHANGE_ME, strong secrets, mode 600)"
  echo "[dry-run] snapshot: $DOCKER_BIN exec $DB_CONTAINER pg_dump -U calendar -Fc calendar > $SNAPSHOT_DIR/predeploy-<time>-$TAG.dump"
  if [ "$ROLLBACK" -eq 1 ]; then
    echo "[dry-run] APP_TAG=$TAG $DOCKER_BIN compose --env-file $ENV_FILE -f $COMPOSE_FILE up -d --no-build --remove-orphans"
  else
    echo "[dry-run] APP_TAG=$TAG $DOCKER_BIN compose --env-file $ENV_FILE -f $COMPOSE_FILE build api"
    echo "[dry-run] APP_TAG=$TAG $DOCKER_BIN compose --env-file $ENV_FILE -f $COMPOSE_FILE build web"
    echo "[dry-run] APP_TAG=$TAG $DOCKER_BIN compose --env-file $ENV_FILE -f $COMPOSE_FILE up -d --no-build --remove-orphans"
  fi
  echo "[dry-run] wait for http://127.0.0.1:$API_PORT_VALUE/v1/health to report version $TAG and for the web app on port $WEB_PORT_VALUE"
  echo "[dry-run] nothing was changed"
  exit 0
fi

check_env

# One deploy at a time (flock is on every Linux server; it is only missing on macOS).
if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE"
  flock -n 9 || die "another deploy is already running ($LOCK_FILE)"
fi

# ── What is running now (the target of an automatic revert) ───────────────────
previous=""
running_image="$("$DOCKER_BIN" inspect --format '{{.Config.Image}}' "$API_CONTAINER" 2>/dev/null || true)"
if [ -n "$running_image" ]; then
  previous="${running_image##*:}"
fi
log "currently running: ${previous:-nothing}"
log "target tag: $TAG$([ "$ROLLBACK" -eq 1 ] && echo ' (rollback, no build)')"

# ── Database snapshot ────────────────────────────────────────────────────────
snapshot_db() {
  local running
  running="$("$DOCKER_BIN" inspect --format '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null || true)"
  if [ "$running" != "true" ]; then
    log "no running database: skipping the snapshot (first deploy)"
    return 0
  fi
  mkdir -p "$SNAPSHOT_DIR"
  chmod 700 "$SNAPSHOT_DIR"
  local file
  file="$SNAPSHOT_DIR/predeploy-$(date -u +%Y%m%dT%H%M%SZ)-$TAG.dump"
  log "snapshotting the database to $file"
  if ! (umask 077 && "$DOCKER_BIN" exec "$DB_CONTAINER" pg_dump -U calendar -Fc calendar >"$file.part"); then
    rm -f "$file.part"
    die "the database snapshot failed; nothing was deployed"
  fi
  if [ ! -s "$file.part" ] || ! "$DOCKER_BIN" exec -i "$DB_CONTAINER" pg_restore --list <"$file.part" >/dev/null; then
    rm -f "$file.part"
    die "the database snapshot is empty or unreadable; nothing was deployed"
  fi
  mv "$file.part" "$file"
  # Keep the newest KEEP_SNAPSHOTS files (the names start with a UTC timestamp,
  # so sorting by name is sorting by age).
  local files=("$SNAPSHOT_DIR"/predeploy-*.dump) old f
  if [ -e "${files[0]}" ]; then
    old="$(printf '%s\n' "${files[@]}" | sort -r | tail -n +"$((KEEP_SNAPSHOTS + 1))" || true)"
    if [ -n "$old" ]; then
      while IFS= read -r f; do rm -f "$f"; done <<<"$old"
    fi
  fi
}

# ── Health: the API must report THIS tag (not a leftover container) ──────────
wait_healthy() {
  local want="$1" deadline=$((SECONDS + HEALTH_TIMEOUT)) live
  while [ "$SECONDS" -lt "$deadline" ]; do
    live="$("$CURL_BIN" -fsS --max-time 5 "http://127.0.0.1:${API_PORT_VALUE}/v1/health" 2>/dev/null || true)"
    if [[ "$live" == *"\"version\":\"$want\""* ]] &&
      "$CURL_BIN" -fsS --max-time 5 "http://127.0.0.1:${API_PORT_VALUE}/v1/health/ready" >/dev/null 2>&1 &&
      "$CURL_BIN" -fsS --max-time 5 "http://127.0.0.1:${WEB_PORT_VALUE}/api/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

images_exist() {
  "$DOCKER_BIN" image inspect "${IMAGE_PREFIX_VALUE}-api:$1" "${IMAGE_PREFIX_VALUE}-web:$1" >/dev/null 2>&1
}

if [ "$ROLLBACK" -eq 1 ]; then
  images_exist "$TAG" || die "images for tag $TAG are not on this server (docker image ls ${IMAGE_PREFIX_VALUE}-api)"
fi

snapshot_db

if [ "$ROLLBACK" -eq 0 ]; then
  # One build at a time keeps memory use low on a shared server.
  log "building the api image"
  compose build api
  log "building the web image"
  compose build web
fi

log "starting tag $TAG"
if compose up -d --no-build --remove-orphans && wait_healthy "$TAG"; then
  log "healthy: tag $TAG is serving"
else
  echo "ERROR: tag $TAG did not become healthy within ${HEALTH_TIMEOUT}s" >&2
  compose logs --tail 40 migrate api web >&2 || true
  if [ "$ROLLBACK" -eq 0 ] && [ -n "$previous" ] && [ "$previous" != "$TAG" ] && images_exist "$previous"; then
    log "reverting to the previous tag $previous"
    COMPOSE_TAG="$previous" compose up -d --no-build --remove-orphans || true
    if wait_healthy "$previous"; then
      log "reverted: tag $previous is serving again. Look at the logs above, fix, and deploy a new tag."
    else
      echo "ERROR: the previous tag $previous is not healthy either. Check: docker compose -f $COMPOSE_FILE ps and logs." >&2
    fi
  fi
  exit 1
fi

[ -n "$previous" ] && [ "$previous" != "$TAG" ] && log "to roll back:  sudo scripts/deploy.sh --rollback $previous"

# ── Tidy: keep the newest KEEP_IMAGES tags of each image, never one in use ────
for svc in api web; do
  old_tags="$("$DOCKER_BIN" image ls "${IMAGE_PREFIX_VALUE}-$svc" --format '{{.Tag}}' 2>/dev/null | grep -vx '<none>' | tail -n +"$((KEEP_IMAGES + 1))" || true)"
  if [ -n "$old_tags" ]; then
    while IFS= read -r t; do
      [ "$t" = "$TAG" ] || [ "$t" = "$previous" ] && continue
      "$DOCKER_BIN" image rm "${IMAGE_PREFIX_VALUE}-$svc:$t" >/dev/null 2>&1 || true
    done <<<"$old_tags"
  fi
done
log "deploy finished"
