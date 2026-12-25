#!/usr/bin/env bash
# deploy/nginx/calendar.conf.example on a real nginx 1.24 (a throwaway container):
# the config loads, and the behaviour the runbook promises is real: HTTPS
# redirect, one copy of each security header, readiness only from the host, rate
# limits on the sign-in routes but not on /v1/auth/me, forwarded-for overwritten,
# real client address taken only from a trusted source, and an access log that
# holds no invitation links, query strings or full addresses. Needs docker.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"

if ! docker info >/dev/null 2>&1 || ! command -v openssl >/dev/null 2>&1; then
  echo "SKIP: docker or openssl is not available"
  exit 0
fi

NAME="calclone-nginx-test-$$"
work="$(mktemp -d)"
cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1
  rm -rf "$work"
}
trap cleanup EXIT

mkdir -p "$work/conf.d" "$work/snippets" "$work/tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=calendar.madebytl.com" \
  -keyout "$work/tls/site-b.pem" -out "$work/tls/site-a.pem" >/dev/null 2>&1

# The real template, with only the certificate paths pointed at the test certificate.
sed -e 's|/etc/ssl/cloudflare/madebytl.com.pem|/tls/site-a.pem|' \
  -e 's|/etc/ssl/cloudflare/madebytl.com.key|/tls/site-b.pem|' \
  "$ROOT/deploy/nginx/calendar.conf.example" >"$work/conf.d/calendar.conf"

# Stand-ins for the two containers, on the loopback ports the template proxies to.
cat >"$work/conf.d/fake-upstreams.conf" <<'EOT'
server {
    listen 127.0.0.1:3030;
    location / {
        add_header X-Frame-Options SAMEORIGIN;
        add_header Content-Security-Policy "default-src 'self'; script-src 'nonce-abc'";
        return 200 "web xff=[$http_x_forwarded_for] real=[$http_x_real_ip]\n";
    }
}
server {
    listen 127.0.0.1:3031;
    location / {
        return 200 "api xff=[$http_x_forwarded_for]\n";
    }
}
EOT

# Trust nobody to begin with: CF-Connecting-IP must be ignored.
echo "real_ip_header CF-Connecting-IP;" >"$work/snippets/calendar-cloudflare-realip.conf"

docker run -d --name "$NAME" \
  -v "$work/conf.d:/etc/nginx/conf.d:ro" \
  -v "$work/snippets:/etc/nginx/snippets:ro" \
  -v "$work/tls:/tls:ro" \
  nginx:1.24 >/dev/null || {
  echo "could not start nginx"
  exit 1
}
sleep 2
if [ "$(docker inspect --format '{{.State.Running}}' "$NAME")" != "true" ]; then
  echo "nginx did not stay up; its log:"
  docker logs "$NAME" 2>&1 | grep -v '^/docker-entrypoint\|^10-listen\|^20-envsubst\|^30-tune'
  exit 1
fi

# curl inside the container, as if the visitor reached https://calendar.madebytl.com
c() { docker exec "$NAME" curl -sk --resolve calendar.madebytl.com:443:127.0.0.1 --resolve calendar.madebytl.com:80:127.0.0.1 "$@"; }
code() { c -o /dev/null -w '%{http_code}' "$@"; }

echo "nginx: the config"
out="$(docker exec "$NAME" nginx -t 2>&1)"
assert_contains "nginx -t accepts the template" "$out" "test is successful"
startup_log="$(docker logs "$NAME" 2>&1)"
assert_not_contains "nginx started without errors" "$startup_log" "emerg"

echo "nginx: HTTP and headers"
out="$(c -o /dev/null -w '%{http_code} %{redirect_url}' 'http://calendar.madebytl.com/page?x=1')"
assert_eq "plain HTTP redirects to HTTPS, keeping the path" "301 https://calendar.madebytl.com/page?x=1" "$out"

hdrs="$(c -D - -o /dev/null https://calendar.madebytl.com/)"
assert_eq "one HSTS header" "1" "$(grep -ic '^strict-transport-security' <<<"$hdrs")"
assert_eq "HSTS has no includeSubDomains" "0" "$(grep -ic 'includeSubDomains' <<<"$hdrs")"
assert_eq "frame protection is DENY" "1" "$(grep -ic '^x-frame-options: DENY' <<<"$hdrs")"
assert_not_contains "the upstream's SAMEORIGIN is hidden" "$hdrs" "SAMEORIGIN"
assert_eq "one X-Frame-Options header" "1" "$(grep -ic '^x-frame-options' <<<"$hdrs")"
assert_contains "the app's own CSP passes through" "$hdrs" "nonce-abc"
assert_not_contains "the server version is not announced" "$hdrs" "nginx/"

echo "nginx: routing and the readiness probe"
assert_contains "/ goes to the web app" "$(c https://calendar.madebytl.com/)" "web xff="
assert_contains "/v1/ goes to the API" "$(c https://calendar.madebytl.com/v1/health)" "api xff="
assert_eq "readiness is allowed from the host itself" "200" "$(code https://calendar.madebytl.com/v1/health/ready)"
ip="$(docker exec "$NAME" hostname -i | awk '{print $1}')"
out="$(docker exec "$NAME" curl -sk --interface "$ip" --resolve "calendar.madebytl.com:443:$ip" -o /dev/null -w '%{http_code}' https://calendar.madebytl.com/v1/health/ready)"
assert_eq "readiness is refused from anywhere else" "403" "$out"
assert_eq "hidden files are never served" "404" "$(code https://calendar.madebytl.com/.hidden-file)"

echo "nginx: limits"
big="$work/big.bin"
head -c 2097152 /dev/zero >"$big"
docker cp "$big" "$NAME:/tmp/big.bin" >/dev/null
assert_eq "a 2 MB body is refused" "413" "$(code -X POST --data-binary @/tmp/big.bin https://calendar.madebytl.com/v1/events)"

codes=""
for _ in $(seq 1 16); do codes="$codes $(code -X POST https://calendar.madebytl.com/v1/auth/demo)"; done
assert_contains "the demo route is rate limited" "$codes" "429"
first="$(awk '{print $1}' <<<"$codes")"
assert_eq "the first request still gets through" "200" "$first"
# Straight away, before anything slow: the zone refills one request every 6 seconds.
assert_contains "the limited response is plain text" "$(c -X POST https://calendar.madebytl.com/v1/auth/demo)" "Too many requests"
codes=""
for _ in $(seq 1 30); do codes="$codes $(code https://calendar.madebytl.com/v1/auth/me)"; done
assert_not_contains "/v1/auth/me is not on the strict limit" "$codes" "429"

echo "nginx: client address"
out="$(c -H 'X-Forwarded-For: 6.6.6.6' https://calendar.madebytl.com/)"
assert_not_contains "a visitor cannot inject X-Forwarded-For" "$out" "6.6.6.6"
assert_contains "the proxy sets it to the connecting address" "$out" "xff=[127.0.0.1]"

docker exec "$NAME" sh -c ': >/var/log/nginx/calendar.access.log'
c -H 'CF-Connecting-IP: 1.2.3.4' https://calendar.madebytl.com/untrusted >/dev/null
printf 'set_real_ip_from 127.0.0.1;\nreal_ip_header CF-Connecting-IP;\n' >"$work/snippets/calendar-cloudflare-realip.conf"
docker exec "$NAME" nginx -s reload >/dev/null 2>&1
sleep 1
out="$(c -H 'CF-Connecting-IP: 1.2.3.4' https://calendar.madebytl.com/trusted)"
assert_contains "a trusted proxy's CF-Connecting-IP is believed" "$out" "xff=[1.2.3.4]"

echo "nginx: the access log holds no personal data"
c 'https://calendar.madebytl.com/invitations/LINKMARKER123?email=someone@example.org&x=1' >/dev/null
c 'https://calendar.madebytl.com/v1/invitations/LINKMARKER456/rsvp?x=1' >/dev/null
sleep 1
log="$(docker exec "$NAME" cat /var/log/nginx/calendar.access.log)"
assert_not_contains "invitation links are not logged" "$log" "LINKMARKER"
assert_not_contains "query strings are not logged" "$log" "someone@example.org"
assert_contains "the invitation id is replaced by a marker" "$log" "/invitations/:token"
assert_contains "an untrusted CF-Connecting-IP was ignored (loopback, last part blanked)" "$log" " 127.0.0.0 "
assert_contains "a trusted visitor address is logged with its last part blanked" "$log" " 1.2.3.0 "
assert_not_contains "the full visitor address is never logged" "$log" "1.2.3.4"

echo "nginx: secret addresses stay out of the other logs too"
c 'http://calendar.madebytl.com/invitations/PLAINMARKER' >/dev/null
assert_not_contains "the HTTPS redirect does not log them" "$(docker logs "$NAME" 2>&1)" "PLAINMARKER"
# One curl for all of them, so that they come fast enough to be refused.
out="$(c 'https://calendar.madebytl.com/v1/invitations/LINKMARKER789/[1-200]')"
assert_contains "too many invitation requests are refused" "$out" "Too many requests"
log="$(docker exec "$NAME" cat /var/log/nginx/calendar.error.log)"
assert_not_contains "a refused request does not log them" "$log" "LINKMARKER"

finish
