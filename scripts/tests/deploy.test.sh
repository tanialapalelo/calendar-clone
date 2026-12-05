#!/usr/bin/env bash
# scripts/deploy.sh against a pretend docker and curl: argument and settings
# checks, the order of a normal deploy, the pre-deploy snapshot, and the
# automatic revert when the new tag never becomes healthy.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"
SCRIPT="$HERE/../deploy.sh"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"

# Pretend docker. State lives in files so the pretend curl can read it:
#   $FAKE_DIR/running_tag   tag the pretend API reports (written by `compose up`)
#   $FAKE_DIR/images        tags that have both images
#   $FAKE_DIR/log           every call, one per line, with the APP_TAG it saw
cat >"$work/bin/docker" <<'SH'
#!/usr/bin/env bash
echo "docker $* [APP_TAG=${APP_TAG:-}]" >>"$FAKE_DIR/log"
case "$1" in
  inspect)
    if [[ "$*" == *'.Config.Image'* ]]; then
      [ -s "$FAKE_DIR/running_tag" ] || exit 1
      echo "calendar-api:$(cat "$FAKE_DIR/running_tag")"
    elif [[ "$*" == *'.State.Running'* ]]; then
      echo "${FAKE_DB_RUNNING:-true}"
    fi
    ;;
  exec)
    if [[ "$*" == *pg_dump* ]]; then
      [ "${FAKE_DUMP_FAIL:-0}" = 1 ] && exit 1
      echo "PGDMP-pretend-dump"
    elif [[ "$*" == *pg_restore* ]]; then
      cat >/dev/null
    fi
    ;;
  image)
    case "$2" in
      inspect)
        for ref in "${@:3}"; do
          tag="${ref##*:}"
          grep -qx "$tag" "$FAKE_DIR/images" || exit 1
        done
        ;;
      ls) cat "$FAKE_DIR/images" ;;
      rm) echo "removed ${3:-}" >>"$FAKE_DIR/log" ;;
    esac
    ;;
  compose)
    for word in "$@"; do
      case "$word" in
        build) exit 0 ;;
        up)
          [ "${FAKE_BROKEN_TAG:-}" = "${APP_TAG:-}" ] || echo "${APP_TAG:-}" >"$FAKE_DIR/running_tag"
          exit 0
          ;;
        logs) exit 0 ;;
      esac
    done
    ;;
esac
exit 0
SH

# Pretend curl: the API reports the tag that is "running".
cat >"$work/bin/curl" <<'SH'
#!/usr/bin/env bash
for last; do :; done
case "$last" in
  */v1/health) printf '{"ok":true,"version":"%s"}' "$(cat "$FAKE_DIR/running_tag" 2>/dev/null)" ;;
  *) printf '{"ok":true}' ;;
esac
SH
chmod +x "$work/bin/docker" "$work/bin/curl"

write_env() { # <file>
  cat >"$1" <<EOT
PUBLIC_URL=https://calendar.example.org
POSTGRES_PASSWORD=0123456789abcdef0123456789abcdef
JWT_SECRET=0123456789abcdef0123456789abcdef0123456789abcdef
EOT
  chmod 600 "$1"
}

new_case() { # resets pretend state
  export FAKE_DIR="$work/state"
  rm -rf "$FAKE_DIR"
  mkdir -p "$FAKE_DIR"
  : >"$FAKE_DIR/log"
  : >"$FAKE_DIR/images"
  : >"$FAKE_DIR/running_tag"
  export ENV_FILE="$work/calendar.env"
  write_env "$ENV_FILE"
  export SNAPSHOT_DIR="$work/snapshots"
  rm -rf "$SNAPSHOT_DIR"
  export LOCK_FILE="$work/deploy.lock"
  export DOCKER_BIN="$work/bin/docker" CURL_BIN="$work/bin/curl"
  export HEALTH_TIMEOUT=3
  unset FAKE_BROKEN_TAG FAKE_DUMP_FAIL FAKE_DB_RUNNING
}

run() { out="$(bash "$SCRIPT" "$@" 2>&1)"; code=$?; log="$(cat "$FAKE_DIR/log")"; }

echo "deploy.sh: arguments"
new_case
run
assert_eq "no tag is a usage error" "2" "$code"
run "bad tag"
assert_eq "a tag with a space is a usage error" "2" "$code"
run --nonsense abc
assert_eq "an unknown option is a usage error" "2" "$code"

echo "deploy.sh: dry run"
new_case
run --dry-run abc123
assert_eq "dry run succeeds" "0" "$code"
assert_contains "dry run prints the build" "$out" "build api"
assert_contains "dry run prints the start" "$out" "up -d --no-build"
assert_eq "dry run calls docker zero times" "" "$log"

echo "deploy.sh: settings file"
new_case
# GOOGLE_CLIENT_ID has no other validation, so only the placeholder check can stop this.
echo 'GOOGLE_CLIENT_ID=CHANGE_ME' >>"$ENV_FILE"
run abc123
assert_eq "a placeholder stops the deploy" "1" "$code"
assert_contains "the message says placeholders are left" "$out" "placeholders left"
assert_contains "the message names the setting" "$out" "GOOGLE_CLIENT_ID"
assert_eq "nothing ran" "" "$log"

new_case
chmod 644 "$ENV_FILE"
run abc123
assert_eq "a world-readable settings file stops the deploy" "1" "$code"
assert_contains "the message says how to fix it" "$out" "chmod 600"

new_case
sed -i.bak 's/^JWT_SECRET=.*/JWT_SECRET=short/' "$ENV_FILE" && rm -f "$ENV_FILE.bak"
run abc123
assert_eq "a short JWT secret stops the deploy" "1" "$code"

new_case
sed -i.bak 's/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=has%percent/' "$ENV_FILE" && rm -f "$ENV_FILE.bak"
run abc123
assert_eq "a non-hex database password stops the deploy" "1" "$code"

echo "deploy.sh: a normal deploy"
new_case
echo "old1" >"$FAKE_DIR/running_tag"
printf 'old1\nabc123\n' >"$FAKE_DIR/images"
run abc123
assert_eq "deploy succeeds" "0" "$code"
snap_count="$(find "$SNAPSHOT_DIR" -name 'predeploy-*-abc123.dump' | wc -l | tr -d ' ')"
assert_eq "one snapshot was written" "1" "$snap_count"
snap_file="$(find "$SNAPSHOT_DIR" -name 'predeploy-*-abc123.dump' | head -n1)"
snap_mode="$(stat -c '%a' "$snap_file" 2>/dev/null || stat -f '%Lp' "$snap_file")"
assert_eq "the snapshot is private" "600" "$snap_mode"
# order: snapshot, build api, build web, up
order="$(grep -n 'pg_dump\|compose.* build api\|compose.* build web\|compose.* up' <<<"$log" | cut -d: -f1 | tr '\n' ' ')"
assert_eq "snapshot, build api, build web, then up" "$(grep -n 'pg_dump' <<<"$log" | head -n1 | cut -d: -f1) $(grep -n 'build api' <<<"$log" | head -n1 | cut -d: -f1) $(grep -n 'build web' <<<"$log" | head -n1 | cut -d: -f1) $(grep -n ' up ' <<<"$log" | head -n1 | cut -d: -f1) " "$order"
assert_contains "build is tagged with the release" "$log" "build api [APP_TAG=abc123]"
assert_contains "it tells how to roll back" "$out" "scripts/deploy.sh --rollback old1"

echo "deploy.sh: the snapshot protects the deploy"
new_case
export FAKE_DUMP_FAIL=1
echo "old1" >"$FAKE_DIR/running_tag"
run abc123
assert_eq "a failed snapshot stops the deploy" "1" "$code"
assert_not_contains "nothing was built" "$log" "build api"
assert_not_contains "nothing was started" "$log" " up "

new_case
export FAKE_DB_RUNNING=false
run abc123
assert_eq "first deploy (no database yet) works" "0" "$code"
assert_contains "it says the snapshot was skipped" "$out" "skipping the snapshot"

echo "deploy.sh: snapshots are pruned"
new_case
export KEEP_SNAPSHOTS=2
mkdir -p "$SNAPSHOT_DIR"
for n in 1 2 3 4; do : >"$SNAPSHOT_DIR/predeploy-2026010${n}T000000Z-x.dump"; done
run abc123
assert_eq "deploy succeeds with old snapshots around" "0" "$code"
left="$(find "$SNAPSHOT_DIR" -name 'predeploy-*.dump' | wc -l | tr -d ' ')"
assert_eq "only the newest two snapshots remain" "2" "$left"
unset KEEP_SNAPSHOTS

echo "deploy.sh: an unhealthy release reverts by itself"
new_case
echo "old1" >"$FAKE_DIR/running_tag"
printf 'old1\nbad1\n' >"$FAKE_DIR/images"
export FAKE_BROKEN_TAG=bad1
run bad1
assert_eq "the deploy reports failure" "1" "$code"
assert_contains "it says the release was unhealthy" "$out" "did not become healthy"
assert_contains "it started the previous tag again" "$log" " up -d --no-build --remove-orphans [APP_TAG=old1]"
assert_contains "it confirms the revert" "$out" "reverted: tag old1 is serving again"
assert_eq "the old tag is what is running" "old1" "$(cat "$FAKE_DIR/running_tag")"

echo "deploy.sh: rollback"
new_case
echo "new2" >"$FAKE_DIR/running_tag"
printf 'new2\nold1\n' >"$FAKE_DIR/images"
run --rollback old1
assert_eq "rollback succeeds" "0" "$code"
assert_not_contains "rollback builds nothing" "$log" " build "
assert_eq "rollback leaves the old tag running" "old1" "$(cat "$FAKE_DIR/running_tag")"

new_case
printf 'new2\n' >"$FAKE_DIR/images"
run --rollback ghost
assert_eq "rollback to an unknown tag fails" "1" "$code"
assert_contains "the message says the images are missing" "$out" "not on this server"
assert_not_contains "nothing was started" "$log" " up "

finish
