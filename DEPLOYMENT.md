# Deployment

The calendar runs self-hosted on one VPS at `https://calendar.madebytl.com`. There is no Vercel, Render, Supabase or Upstash dependency at runtime: the database is a private Postgres container, and the only outside services are Cloudflare (DNS, proxy, backups storage), Google (sign-in) and Brevo (email over its HTTP API).

The step-by-step runbooks are in [`docs/runbooks/`](docs/runbooks/README.md). This page is the map, plus the things worth knowing before you rely on it.

## The shape

```
visitor -> Cloudflare (proxied, Full strict) -> nginx (Origin certificate)
              /v1/*  -> 127.0.0.1:3031  api   (NestJS)   \
              others -> 127.0.0.1:3030  web   (Next.js)   > docker compose project "calendar-prod"
                                         db    (Postgres 17, internal network, no published port)
                                         migrate (one-shot, before the api starts)
```

- **One host.** nginx serves the site and proxies `/v1/*` to the API, so the session cookie is first-party (`__Host-` prefixed, `HttpOnly`, `Secure`, `SameSite=Lax`) and there is no CORS and no token in any URL. A second hostname was not needed.
- **Build once, run anywhere.** Both images contain no secret. Every setting comes from the environment when the container starts; the web image bakes in only the internal API address (`http://api:3001`).
- **Hardened containers.** Non-root user, read-only root filesystem, all Linux capabilities dropped (the database keeps the five it needs to drop privileges), `no-new-privileges`, memory and process limits, log rotation, health checks, restart policy. The database sits on an internal network with no route to the internet.
- **Safe releases.** `scripts/deploy.sh` snapshots the database, builds, migrates, waits for the new version to report itself healthy, and reverts to the previous version by itself if it does not. Images are tagged per release, so a rollback is one command.
- **Backups.** A systemd timer dumps the database nightly to a private R2 bucket; `scripts/restore.sh` and the drill script are tested against a real Postgres.

## Settings

All of them, with comments, are in [`.env.production.example`](.env.production.example). On the server the real file is `/etc/calendar/calendar.env` (mode 600, root only, never in the repository). The deploy script refuses to run while a `CHANGE_ME` placeholder is left.

## What the app does for abuse and privacy

- Rate limits at three layers: Cloudflare (optional rule), nginx (strict on sign-in and demo routes, looser on the rest), and the API (per route, per IP). Demo creation and invitation emails also have global and per-user caps, and a daily cap on all outgoing email.
- Demo accounts are private, wiped nightly, cannot send invitations, and never receive email.
- A signed-in user can delete their account and all their data from the account menu. The privacy page at `/privacy` says what is stored, who else sees it, and how long backups are kept (about 30 days, set by the R2 lifecycle rule in the backup runbook).
- Logs carry no cookies, headers, addresses, query strings or invitation links. The nginx access log blanks the last part of the visitor address and hides invitation links. Optional Sentry reports are stripped of request data before they leave the server.

## Try the production stack on your own machine

Needs docker. This builds the same images and starts the same stack, with throwaway secrets, behind plain ports (no nginx, no Cloudflare). The API refuses to start in production mode with an `http://` address, so this uses `https://localhost` as the public address; the session cookie is `Secure`, so signing in over plain `http://localhost` will not stick. For the full flow (demo account, create and delete an event, account deletion) put nginx with a self-signed certificate in front, as `scripts/tests/nginx.test.sh` does, and open the `https://` address with certificate warnings ignored.

```bash
cp .env.production.example /tmp/calendar-local.env
# edit it: replace each CHANGE_ME (any hex string for the two secrets), set PUBLIC_URL=https://localhost,
# and leave the Google and Brevo values empty
chmod 600 /tmp/calendar-local.env
ENV_FILE=/tmp/calendar-local.env SNAPSHOT_DIR=/tmp/calendar-snapshots LOCK_FILE=/tmp/calendar-deploy.lock \
  scripts/deploy.sh local1
curl -s http://127.0.0.1:3031/v1/health
```

Stop it with `docker compose --env-file /tmp/calendar-local.env -f compose.prod.yml down` (add `-v` only if you also want to delete the local database).

## Known limits and residual risks

These are deliberate trade-offs or things outside this repository. None is hidden.

1. **Single server, single copy.** One VPS, one database container. A disk or provider failure loses everything newer than the last nightly backup (up to a day). Nightly dumps are the only copy off the server.
2. **Short outage during a deploy.** The API restarts when a release is deployed (a few seconds). A release that cannot start leaves the API down until the health check gives up (two minutes) and the automatic revert finishes.
3. **Rate-limit counters live in memory.** Per-IP limits, the demo caps and the daily email cap reset when the API restarts, so a restart gives an abuser a fresh allowance. nginx and Cloudflare limits are not affected. This is acceptable for one instance; two instances would each count separately.
4. **Reminders are at most once.** A crash in the few milliseconds between claiming a reminder and handing it to Brevo loses that one reminder rather than risking a duplicate. A restore can send a reminder a second time (the restore runbook says why).
5. **Reminder and invitation emails are capped per account** (50 reminders and 120 invitation emails a day by default), so one account cannot use up the daily limit of the mail provider. Past the cap a reminder is skipped, not queued.
6. **No password sign-in, so no password reset.** Sign-in is Google only (plus demo accounts). Access depends on the user's Google account.
7. **The origin server is reachable directly.** A direct request to the server's address bypasses Cloudflare. nginx's own limits still apply, and nginx does not believe a forged visitor address from outside Cloudflare's ranges, but Cloudflare's protections do not. The DNS runbook lists optional hardening (firewall to Cloudflare ranges, Authenticated Origin Pulls).
8. **Location search calls OpenStreetMap from the browser.** The event location field sends what the user types to OpenStreetMap's public Nominatim service. It is disclosed on the privacy page and allowed in the Content-Security-Policy; there is no key and no server-side proxy.
9. **Third-party dependencies at build time.** The web build downloads the Geist fonts from Google Fonts once per build and bundles them (visitors never contact Google for fonts). The Docker builds download packages from npm and Debian.
10. **Transitive dependency advisories.** Critical and high advisories in production dependencies were fixed (Next.js 16.5.0 and others). Run `pnpm audit --prod` to see what remains; Dependabot keeps proposing upgrades, and the Prisma 7 upgrade is deliberately left for its own change.
11. **Web client errors are not reported.** Client-side Sentry was removed so no browser data leaves for a third party; server errors are logged and optionally sent to Sentry with personal data stripped.
12. **Not verified outside a real deployment:** Google sign-in, Brevo delivery and the Cloudflare behaviour (real-address header, Full strict). The app and scripts were tested locally with stand-ins (a local Brevo stand-in, a self-signed certificate, a pretend bucket); the runbooks end with checks to run on the real server.
13. **Existing data from the previous hosting is not migrated.** This is a fresh database. A dump from another Postgres provider will not restore cleanly with `scripts/restore.sh` (it expects a dump of this app's own database), so plan an export and import by hand if there is data to keep.
