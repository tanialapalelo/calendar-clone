# Runbooks: running the calendar on the VPS

The site runs at `https://calendar.madebytl.com`, self-hosted on the shared VPS. Everything below is done by the person who owns the server and the accounts. Nothing here contains a real value: no address, no key, no password.

## How it is put together

```
visitor ── Cloudflare (proxied, Full strict) ── nginx on the VPS (Origin certificate)
                                                   │  /v1/*  -> 127.0.0.1:3031  api  (NestJS)
                                                   │  the rest -> 127.0.0.1:3030  web  (Next.js)
                                  docker compose project "calendar-prod"
                                     db (Postgres 17, private network, no published port)
                                     migrate (one-shot, runs before the api starts)
                                     api, web
```

- One hostname serves the site and the API, so the login cookie is first-party and there is no CORS.
- The database is only reachable from the api container. Its data lives in the Docker volume `calendar-prod_pgdata`.
- Reminder emails and the demo clean-up run inside the api container, guarded by a database lock, so a restart or a second copy never sends a reminder twice.
- Email goes out through Brevo's HTTP API only.

## What to read, in order

First time only, in this order:

1. [dns-cloudflare.md](dns-cloudflare.md): DNS record, SSL mode, Cloudflare settings that matter for this site.
2. [integrations.md](integrations.md): Google sign-in and Brevo sender, the two outside accounts the app needs.
3. [server-setup.md](server-setup.md): create the settings file, install the nginx site, run the first deploy.
4. [backup.md](backup.md): the R2 bucket, the nightly timer, and the first restore drill.

Afterwards, day to day:

- [deploy.md](deploy.md): ship a new version.
- [rollback.md](rollback.md): go back to the previous version.
- [restore.md](restore.md): restore data from a backup (and the monthly drill).

## Files these runbooks use

| File | Purpose |
|---|---|
| `.env.production.example` | every setting, with comments; copied to `/etc/calendar/calendar.env` on the server |
| `compose.prod.yml` | the production stack |
| `deploy/nginx/calendar.conf.example` | the nginx site, copied to `/etc/nginx/sites-available/calendar` |
| `deploy/backup.conf.example` | backup settings, copied to `/etc/calendar/backup.conf` |
| `deploy/systemd/calendar-backup.{service,timer}` | the nightly backup |
| `scripts/deploy.sh` | deploy and rollback |
| `scripts/backup.sh`, `scripts/restore.sh`, `scripts/restore-drill.sh` | backup, restore, restore drill |
| `scripts/cloudflare-realip.sh` | writes the list of Cloudflare addresses nginx should trust |
| `scripts/tests/run.sh` | tests for all of the above (needs docker) |

## Where things live on the server

| What | Where |
|---|---|
| the repository | `/opt/calendar/app` |
| settings (secrets) | `/etc/calendar/calendar.env`, mode 600, root only |
| backup settings (secrets) | `/etc/calendar/backup.conf`, mode 600, root only |
| nginx site | `/etc/nginx/sites-available/calendar` (linked into `sites-enabled`) |
| Cloudflare address list | `/etc/nginx/snippets/calendar-cloudflare-realip.conf` |
| Origin certificate | `/etc/ssl/cloudflare/` (shared with the other sites on this domain) |
| pre-deploy database snapshots | `/var/backups/calendar` (the newest 5 are kept) |
| nginx logs | `/var/log/nginx/calendar.access.log` and `calendar.error.log` |
| container logs | `docker compose -f compose.prod.yml logs` (rotated, 5 files of 10 MB each) |

## Rules that keep the other sites safe

- Never edit another site's nginx file, compose project or settings.
- Everything of this project is named `calendar` or `calclone_`, so nothing collides. Before enabling the nginx site, the runbook has you check that.
- Commands that change the server say `sudo`. Commands that only look do not.
