# Runbook: nightly backups to Cloudflare R2

Goal: the database is dumped every night and stored in a **private** R2 bucket. The database holds the only copy of every user's calendar, so a backup that was never restored does not count: finish this runbook with the restore drill.

If the server already has an encrypted backup job that covers the other projects, you can add this database to it instead of following steps 1 to 4: one `docker exec calendar-prod-db-1 pg_dump -U calendar -Fc calendar` line for the dump, plus `/etc/calendar/calendar.env` in its list of files. Its oldest copies must not outlive the six months the privacy page promises. The restore drill is still required.

Otherwise, use a bucket and an API token created only for this project (do not reuse the ones from other sites), so one leaked token never reaches more than one project.

## What the script does

`scripts/backup.sh` (tested against a real Postgres, see `scripts/tests/restore.test.sh`):

1. Runs `pg_dump -Fc` **inside the Postgres container**, as the container's own superuser over its local socket. No database password is ever on a command line.
2. Checks the dump is not empty and that `pg_restore --list` can read it.
3. Uploads it with the AWS CLI to `s3://<bucket>/calendar/postgres/calendar/<UTC time>.dump` through R2's S3-compatible endpoint.
4. Exits non-zero if any step failed (the systemd unit then shows `failed`).

`scripts/backup.sh --dry-run` prints what it would do and touches nothing.

The dumps contain personal data (email addresses and calendar content). They are written with mode 0600 into a private temporary folder that is deleted on exit, and the bucket must stay private. Demo accounts are wiped nightly at 03:30 UTC, just after the dump is taken, so a dump can contain a few of them; they are deleted again in the next clean-up after a restore.

## 1. Create the bucket and the token (Cloudflare dashboard)

- [ ] **R2 object storage** > **Create bucket**. Name it for this project. Leave public access **off** (no public URL, no custom domain).
- [ ] R2 > **Manage** next to API Tokens > **Create API token**.
  - Permission: **Object Read & Write**.
  - Scope it to **this one bucket** only.
  - Copy the **Access Key ID**, the **Secret Access Key** (shown once) and the S3 endpoint (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`) straight into your password manager.
- [ ] **Retention**: bucket > **Settings** > **Object Lifecycle Rules** > **Add rule**: delete objects **30 days** after creation. The privacy page tells users backups are kept for up to about six months, so never keep them longer than that without changing the page. The Object Read & Write token cannot manage lifecycle rules, and the script deletes nothing on purpose, so this is a dashboard step.

## 2. Install on the server

```bash
# the AWS CLI must exist (the other projects on this server may already have it)
aws --version

# the settings file, readable by root only
cd /opt/calendar/app
sudo install -m 0600 -o root -g root deploy/backup.conf.example /etc/calendar/backup.conf
sudoedit /etc/calendar/backup.conf
```

Replace every `CHANGE_ME` (bucket name, endpoint, the two token values) with the values from your password manager.

Then install the timer. The repository is in `/opt/calendar/app`; if yours is elsewhere, change the `ExecStart` path in the service file first.

```bash
sudo cp /opt/calendar/app/deploy/systemd/calendar-backup.service /etc/systemd/system/
sudo cp /opt/calendar/app/deploy/systemd/calendar-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now calendar-backup.timer
systemctl list-timers calendar-backup.timer
```

## 3. Test by hand before trusting the timer

```bash
# what it would do, touching nothing
sudo bash -c 'set -a; . /etc/calendar/backup.conf; set +a; /opt/calendar/app/scripts/backup.sh --dry-run'

# a real run through systemd, exactly as the timer will do it
sudo systemctl start calendar-backup.service
journalctl -u calendar-backup -n 20 --no-pager
```

Expected: `ok: calendar -> calendar/postgres/calendar/<time>.dump` and `backup finished`. In the R2 dashboard the object has a size above zero.

> **Unverified, check on the first real run:** recent AWS CLI versions send extra integrity checksums by default, and I could not confirm in Cloudflare's documentation whether R2 accepts them for every request type. If the upload fails with a checksum or `NotImplemented` style error, uncomment the two `AWS_..._CHECKSUM_...=when_required` lines in `/etc/calendar/backup.conf` and run the test again.

## 4. Check it ran by itself

The day after installing:

```bash
systemctl status calendar-backup.service
journalctl -u calendar-backup --since yesterday --no-pager
```

A failed run shows `failed` there. There is no alert by default: look at it when you deploy, and once a week. For an alert, put a monitor URL in `BACKUP_HEARTBEAT_URL` in `/etc/calendar/backup.conf` (any "dead man's switch" service): the script fetches it only after a fully successful backup, so a missed ping means a missed backup.

## 5. The restore drill (do it now, then monthly)

See [restore.md](restore.md), section "The drill". It restores the newest dump into a scratch database and compares every table with the live one.

## Done when

- [ ] The timer ran at least once by itself and the dump has a sensible size in R2.
- [ ] The restore drill passed.
- [ ] The bucket is private, the token is scoped to it, and the 30 day rule exists.
