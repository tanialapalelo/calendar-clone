# Runbook: deploy a new version

Use this for every release after the first one (the first one is in [server-setup.md](server-setup.md)). It takes a few minutes. The site stays up while the images build; the switch itself is a few seconds.

## What the script does for you

`scripts/deploy.sh <tag>`:

1. Checks the settings file: no `CHANGE_ME` left, strong secrets, file readable by root only.
2. Takes a database snapshot in `/var/backups/calendar` (the newest 5 are kept). If the snapshot fails, nothing is deployed.
3. Builds the `api` image and then the `web` image, tagged with `<tag>`.
4. Starts the stack. The one-shot `migrate` service applies database migrations first; the API only starts if that worked. If a migration fails, the old API keeps running.
5. Waits until the API reports this exact tag, the database answers, and the web app answers.
6. If that never happens within two minutes, it starts the previous tag again by itself, prints the container logs, and exits with an error.
7. Removes old image tags (the newest 5 of each are kept, and the running one and the previous one are never removed).

## Steps

```bash
cd /opt/calendar/app

# 1. Look at what is about to ship
sudo git fetch origin
sudo git log --oneline HEAD..origin/main        # the commits you are about to deploy

# 2. Update the code (main, or a specific commit id)
sudo git checkout main
sudo git pull --ff-only origin main

# 3. Deploy. The tag is the short commit id, so a tag always names exactly one version.
TAG="$(sudo git rev-parse --short HEAD)"
sudo scripts/deploy.sh --dry-run "$TAG"          # optional: prints the plan, changes nothing
sudo scripts/deploy.sh "$TAG"
```

Success ends with `healthy: tag <tag> is serving`, `to roll back:  sudo scripts/deploy.sh --rollback <previous tag>` and `deploy finished`. Write the previous tag down: it is your rollback.

Failure prints `did not become healthy` and, if there was a previous version, `reverted: tag <previous> is serving again`. The site is on the old version again. Note that a release that cannot start leaves the API down until the check gives up (two minutes) and the revert finishes, so deploy when a short outage is acceptable. Read the log lines it printed, fix, and deploy again with a new commit.

## Check it

```bash
curl -s https://calendar.madebytl.com/v1/health         # {"ok":true,"version":"<tag>"}
sudo docker compose --env-file /etc/calendar/calendar.env -f compose.prod.yml ps
```

All four lines should say `healthy` (db, api, web) or `Exited (0)` (migrate, which only runs once per deploy). In a browser: open the site, use **Try demo account**, create and delete an event.

## Rules for releases (so a rollback stays possible)

- **Migrations only move forward.** A rollback starts the old code against the newer database. So each release's migrations must work with the release before it: add columns and tables; do not drop or rename a column in the same release that stops using it. Do the destructive step one release later.
- Changing a setting is a deploy too: edit `/etc/calendar/calendar.env`, then run `sudo scripts/deploy.sh "<current tag>"`. It rebuilds from cache in seconds and restarts only what changed.
- `POSTGRES_PASSWORD` is only read the first time the database is created. Changing it later in the file does not change the database and will break the connection.
- Never run `docker compose down -v`: the `-v` deletes the database volume.

## Resource note

The server is shared. The build uses about 2 GB of memory for a few minutes; running the stack uses about 1 GB (limits: db 384 MB, api 384 MB, web 512 MB). If the server is busy, deploy at a quiet time. The two builds run one after the other on purpose.
