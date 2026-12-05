#!/usr/bin/env bash
# scripts/cloudflare-realip.sh: builds the nginx snippet from the lists, and
# refuses (printing nothing) when a list is empty or has an odd line.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"
SCRIPT="$HERE/../cloudflare-realip.sh"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# A stand-in for curl that serves lists from files chosen by the test.
cat >"$work/curl" <<'SH'
#!/usr/bin/env bash
for last; do :; done
case "$last" in
  *ips-v4) cat "$FAKE_V4" ;;
  *ips-v6) cat "$FAKE_V6" ;;
  *) exit 22 ;;
esac
SH
chmod +x "$work/curl"

printf '173.245.48.0/20\n103.21.244.0/22\n' >"$work/v4.ok"
printf '2400:cb00::/32\n2606:4700::/32\n' >"$work/v6.ok"

echo "cloudflare-realip.sh"

out="$(CURL_BIN="$work/curl" FAKE_V4="$work/v4.ok" FAKE_V6="$work/v6.ok" bash "$SCRIPT" 2>/dev/null)"
assert_contains "trusts the published v4 range" "$out" "set_real_ip_from 173.245.48.0/20;"
assert_contains "trusts the published v6 range" "$out" "set_real_ip_from 2606:4700::/32;"
assert_contains "reads the visitor from CF-Connecting-IP" "$out" "real_ip_header CF-Connecting-IP;"

: >"$work/v4.empty"
out="$(CURL_BIN="$work/curl" FAKE_V4="$work/v4.empty" FAKE_V6="$work/v6.ok" bash "$SCRIPT" 2>/dev/null)"
code=$?
assert_eq "an empty list fails" "1" "$code"
assert_eq "an empty list prints nothing" "" "$out"

printf '173.245.48.0/20\n1.2.3.4; deny all\n' >"$work/v4.bad"
out="$(CURL_BIN="$work/curl" FAKE_V4="$work/v4.bad" FAKE_V6="$work/v6.ok" bash "$SCRIPT" 2>/dev/null)"
code=$?
assert_eq "an odd line fails" "1" "$code"
assert_eq "an odd line prints nothing" "" "$out"

finish
