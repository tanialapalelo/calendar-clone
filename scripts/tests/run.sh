#!/usr/bin/env bash
# Runs every script test. The restore test needs docker and skips itself without it.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
failed=0
for t in realip deploy restore nginx; do
  echo "=== $t"
  bash "$HERE/$t.test.sh" || failed=1
done
exit "$failed"
