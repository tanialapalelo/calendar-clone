# Runbook: roll back

Two situations: the new code is bad (most common), or a database migration was bad (rare).

## A. The new code is bad: start the previous version

Old versions stay on the server as images, so this is one command and no build.

```bash
cd /opt/calendar/app

# which versions are available (newest first)
sudo docker image ls calendar-api --format '{{.Tag}}\t{{.CreatedSince}}'

# start the previous one (the deploy that just ran printed it as "to roll back")
sudo scripts/deploy.sh --rollback <previous tag>
```

The script checks that both images for that tag exist, takes a fresh database snapshot, starts that version, and waits until the API reports it. Then:

```bash
curl -s https://calendar.madebytl.com/v1/health      # shows the tag now running
```

A failed deploy already reverts by itself (see deploy.md); use this when the new version started fine but behaves badly.

After a rollback, deploy a fixed version under a new tag. Do not re-deploy the bad tag.

### What a rollback does to the database

Nothing: migrations only move forward, so the database keeps the new structure and the old code runs against it. That works when the release followed the rule in deploy.md (additive migrations). If the old code cannot work with the new structure, use B.

## B. A migration was bad: put the database back

Every deploy takes a snapshot first, in `/var/backups/calendar`, named `predeploy-<time>-<tag>.dump`. Restoring it throws away everything written after it was taken (usually minutes; check the time in the name, it is UTC).

```bash
cd /opt/calendar/app
sudo ls -lt /var/backups/calendar | head

# 1. Roll the code back first, so the old code is what starts afterwards
sudo scripts/deploy.sh --rollback <previous tag>

# 2. Look at the plan (changes nothing)
sudo scripts/restore.sh /var/backups/calendar/predeploy-<time>-<tag>.dump

# 3. Do it
sudo scripts/restore.sh /var/backups/calendar/predeploy-<time>-<tag>.dump --yes
```

`restore.sh` stops the app, restores into a new database, checks it, swaps it in, and starts the app again. The database you replaced is kept as `calendar_broken_<time>`; restore.md says how to look at it and when to drop it.

Because the old code is running on an older database structure, the `migrate` step may apply the migrations again when the app starts. If that is the problem you are rolling back from, deploy a fixed version instead of leaving the old tag running for long.

## Afterwards

- Write down what happened and which tag was bad.
- Check the site by hand: login page, demo account, create and delete an event.
- Check the reminders still go out (integrations.md, the Brevo check) if the rollback was about email.
