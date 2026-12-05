# Runbook: DNS and Cloudflare

Goal: `https://calendar.madebytl.com` goes through Cloudflare to your server, encrypted all the way (Full strict), and visitors' real addresses reach the app.

This is dashboard work. Do it before the first deploy so the certificate and DNS are ready; the site simply will not answer until the server steps are done.

## 1. The DNS record

Cloudflare dashboard > the `madebytl.com` zone > **DNS** > **Records** > **Add record**:

| Type | Name | Content | Proxy status |
|---|---|---|---|
| `A` | `calendar` | the server's public IPv4 address (the same one the other sites on this server use) | **Proxied** (orange cloud) |
| `AAAA` (only if the other sites have one) | `calendar` | the server's public IPv6 address | **Proxied** |

Proxied matters: it hides the server address, applies Cloudflare's protections, and is what makes the real-address handling in nginx correct.

## 2. SSL mode: Full (strict)

Dashboard > **SSL/TLS** > **Overview**. The encryption mode must be **Full (strict)** for this hostname.

- If the zone is already on **Full (strict)** (the other sites on this domain need it too), nothing to change.
- If it is on anything else, do not switch the whole zone without checking the other sites. Use a **Configuration Rule** for this hostname only: **Rules** > **Configuration Rules** > **Create rule**, "If Hostname equals `calendar.madebytl.com`", then set **SSL** to **Strict**.

Why: Full (strict) makes Cloudflare verify the Origin certificate on your server. Plain "Full" or "Flexible" would let traffic travel unverified or unencrypted between Cloudflare and the server.

## 3. The Origin certificate

nginx uses a Cloudflare **Origin Certificate**. The other sites on `madebytl.com` already use one, stored in `/etc/ssl/cloudflare/`. Reuse it if it covers this hostname:

```bash
ls -l /etc/ssl/cloudflare/
sudo openssl x509 -in /etc/ssl/cloudflare/madebytl.com.pem -noout -subject -enddate -ext subjectAltName
```

You want `DNS:*.madebytl.com` (or `DNS:calendar.madebytl.com`) in the list and an end date in the future. If so, `deploy/nginx/calendar.conf.example` already points at those files and you are done with this step.

If there is no suitable certificate: dashboard > **SSL/TLS** > **Origin Server** > **Create Certificate**. Hostnames: `madebytl.com` and `*.madebytl.com` (or just `calendar.madebytl.com`), 15 years. Save the certificate and the private key on the server only, the key readable by root alone:

```bash
sudo install -d -m 755 /etc/ssl/cloudflare
sudoedit /etc/ssl/cloudflare/madebytl.com.pem        # paste the certificate
sudo install -m 600 -o root -g root /dev/null /etc/ssl/cloudflare/madebytl.com.key
sudoedit /etc/ssl/cloudflare/madebytl.com.key        # paste the private key
```

If your file names differ, change the two `ssl_certificate` lines in `/etc/nginx/sites-available/calendar` (step 4 of server-setup.md). Never put the key in the repository, a chat, or a ticket.

## 4. Settings that matter for this site

Dashboard, for the `calendar.madebytl.com` hostname or the zone as a whole if the other sites agree:

- **SSL/TLS** > **Edge Certificates** > **Always Use HTTPS**: on.
- **Speed** > **Optimization** > **Content Optimization**: **Rocket Loader off**. The site sets a strict Content-Security-Policy with a fresh nonce on every page; Rocket Loader rewrites scripts and would break it.
- **Security** > **Settings**: **Email Address Obfuscation** and **Server-side Excludes** off for this hostname. They inject their own script into pages, which the Content-Security-Policy correctly refuses (harmless, but it fills the browser console with errors).
- **Caching**: leave the default. The site sends its own cache headers; `/v1/*` responses are never cached.
- Optional but useful: **Security** > **WAF** > **Rate limiting rules** > one rule on URI path starting with `/v1/auth/` (for example 20 requests per 10 seconds per IP, action Block). The app and nginx already limit these routes; this adds a layer in front of the server. The free plan allows one rule.

## 5. What to check

From any machine (not the server):

```bash
dig +short calendar.madebytl.com            # returns Cloudflare addresses, not your server's
curl -sI https://calendar.madebytl.com/ | head -5
```

Before the server steps are done, the curl will show a Cloudflare error page (5xx). That is expected. After server-setup.md it should show `HTTP/2 200` or a redirect to `/login`, with `strict-transport-security` and `content-security-policy` headers.

## 6. Housekeeping: keep the trusted address list current

nginx only believes the visitor address from Cloudflare's own ranges (`calendar-cloudflare-realip.conf`). Cloudflare occasionally changes the ranges. Refresh the list now and then (every few months is enough; the command refuses to write a bad list):

```bash
cd /opt/calendar/app
sudo scripts/cloudflare-realip.sh | sudo tee /etc/nginx/snippets/calendar-cloudflare-realip.conf.new >/dev/null \
  && sudo mv /etc/nginx/snippets/calendar-cloudflare-realip.conf.new /etc/nginx/snippets/calendar-cloudflare-realip.conf \
  && sudo nginx -t && sudo systemctl reload nginx
```

If the script prints an error, nothing is replaced.

## Hardening you may want later (not required)

The server is reachable directly by its address, not only through Cloudflare. A direct request still hits nginx's rate limits, and nginx does not believe a forged visitor address from outside Cloudflare's ranges, so direct requests cannot dodge the per-visitor limits. If you want to close that door anyway, allow port 443 only from Cloudflare's published ranges in the server firewall, or enable **Authenticated Origin Pulls** (Cloudflare dashboard > SSL/TLS > Origin Server). Check the other sites on the server first: these are server-wide.
