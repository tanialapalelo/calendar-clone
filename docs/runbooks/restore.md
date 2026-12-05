# Runbook: restore a backup (and the restore drill)

A backup that was never restored is a hope, not a backup. This is both the drill (after the first backup, then monthly) and the real recovery.

Everything runs on the server. In each command block, the first lines load the backup settings into your shell for that one command (`set -a; . ...; set +a`), so no secret is left in your environment afterwards.

## The drill: restore into a scratch database and compare

`scripts/restore-drill.sh` restores a dump into a **scratch** database (`calendar_restore`), compares every table with the live database (row count and a fingerprint of the content, so a swapped row is noticed too), prints `ok` or `DIFF` per table, and drops the scratch database again. It refuses to run if the scratch database already exists and never writes to the live one.

```bash
cd /opt/calendar/app

# a fresh dump first, so everything should match exactly
sudo bash -c 'set -a; . /etc/calendar/backup.conf; set +a; scripts/backup.sh'

# restore the newest dump from R2 and compare
sudo bash -c 'set -a; . /etc/calendar/backup.conf; set +a; scripts/restore-drill.sh --latest calendar'
```

Expected: a table of counts, every line `ok`, and `restore drill passed: every table matches the live database`.

A `DIFF` is legitimate if the live data changed between the dump and the check. Demo accounts come and go all day, so the `User`, `Calendar` and `Event` tables can differ by the demo rows; run the backup again right before the drill, and read the DIFF lines with that in mind. A `DIFF` on `_prisma_migrations`, or an error, is not legitimate: stop and investigate.

Write the date and result in your notes. Do not paste real user data.

## Real recovery: the database is lost or damaged

```bash
cd /opt/calendar/app

# what dumps exist (newest last)
sudo bash -c 'set -a; . /etc/calendar/backup.conf; set +a; scripts/restore.sh --list'

# the plan for the newest one: changes NOTHING
sudo bash -c 'set -a; . /etc/calendar/backup.conf; set +a; scripts/restore.sh --latest'

# do it
sudo bash -c 'set -a; . /etc/calendar/backup.conf; set +a; scripts/restore.sh --latest --yes'
```

To restore a dump you already have as a file (for example a pre-deploy snapshot), give the path instead of `--latest`: `sudo scripts/restore.sh /var/backups/calendar/predeploy-<time>-<tag>.dump --yes` (no R2 settings are needed for a local file).

What `--yes` does, in order:

1. Fetches the dump and checks that it can be read. If it cannot, nothing has been touched.
2. Stops the `web` and `api` containers, so nothing writes while it works.
3. Restores into a **new** database `calendar_new` and checks it holds the app's tables. If that fails, the live database was never touched, the new one is dropped, and the app is started again.
4. Swaps names in one step: the live database becomes `calendar_broken_<time>`, the new one becomes `calendar`.
5. Starts `web` and `api`. The `migrate` step brings an older dump up to the current structure.

Anything written after the dump was taken is gone from the live database (up to one day with the nightly dump). The previous database is kept as `calendar_broken_<time>` so you can still look inside it:

```bash
# look at the kept database (the name is printed at the end of the restore)
sudo docker exec calendar-prod-db-1 psql -U calendar -d postgres -c '\l'
sudo docker exec calendar-prod-db-1 psql -U calendar -d calendar_broken_<time> -c 'select count(*) from "User"'
```

Once the site is confirmed good, drop it (the exact command is printed at the end of the restore):

```bash
sudo docker exec calendar-prod-db-1 psql -U calendar -d postgres -c 'DROP DATABASE calendar_broken_<time>'
```

Check the site afterwards: login page, demo account, sign in with Google, your own events.

### Side effects to know about

- **Reminders may repeat once.** A reminder that was sent after the dump was taken is no longer recorded as sent, so it can be sent again once the restored app starts. That is a duplicate email, never a missed one.
- **Sessions of users created after the dump end.** Their accounts no longer exist, so their cookies stop working (they sign in again; with Google that creates the account again, empty).
- Demo accounts in the dump are removed by the next hourly clean-up if they are older than `DEMO_MAX_AGE_HOURS`.

## Leftovers

After a drill or a restore, there should be no scratch databases except the `calendar_broken_*` you are keeping on purpose:

```bash
sudo docker exec calendar-prod-db-1 psql -U calendar -d postgres -c '\l'
```

`calendar_restore` or `calendar_new` in that list means a run was interrupted: drop it with `DROP DATABASE <name>` (the scripts refuse to start while one exists, to protect you from reusing stale data).

## Done when

- [ ] The drill passed against production data and the result is in your notes.
- [ ] No leftover scratch databases.
