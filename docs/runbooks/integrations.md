# Runbook: Google sign-in and Brevo email

The app needs two outside accounts. Both are set up in their own dashboards; the values go into `/etc/calendar/calendar.env` (server-setup.md, step 2). Never paste a key or secret anywhere except that file and your password manager.

## Google sign-in

Sign-in is Google only (there are no passwords in this app, so there is no password reset). The app asks for the `openid`, `email` and `profile` scopes and nothing else.

1. Open the [Google Cloud console](https://console.cloud.google.com), pick or create a project for this app.
2. **APIs & Services** > **OAuth consent screen**:
   - User type **External**.
   - App name and support email as you like.
   - **App domain**: home page `https://calendar.madebytl.com`, privacy policy `https://calendar.madebytl.com/privacy`.
   - **Authorised domains**: `madebytl.com`.
   - Scopes: only `openid`, `email`, `profile` (these are the non-sensitive ones, so no Google verification review is needed).
   - Publishing status: **In production**. While it says "Testing", only listed test users can sign in.
3. **APIs & Services** > **Credentials** > **Create credentials** > **OAuth client ID**, type **Web application**:
   - **Authorised JavaScript origins**: `https://calendar.madebytl.com`
   - **Authorised redirect URIs**: `https://calendar.madebytl.com/v1/auth/google/callback`
4. Copy the **Client ID** and **Client secret** into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `/etc/calendar/calendar.env`.

The redirect URI must match exactly, including `https` and no trailing slash. The app builds it from `PUBLIC_URL` in the settings file, so if you ever change the address, change both.

Check after the first deploy: open the site, press **Continue with Google**, sign in. You land on the calendar. If Google shows `redirect_uri_mismatch`, the URI in step 3 differs from `PUBLIC_URL` + `/v1/auth/google/callback`.

Leaving the two Google settings empty is allowed: the site then runs with demo accounts only and the Google button fails.

## Brevo (email)

The app sends invitation emails and event reminders through Brevo's HTTP API (HTTPS, port 443). It never uses SMTP, which most hosting networks block.

You authenticate the sending domain in Brevo yourself (SPF, DKIM, DMARC for the domain in `MAIL_FROM`). The app only needs two values:

1. In Brevo: **SMTP & API** > **API keys** > **Generate a new API key**. Put it in `BREVO_API_KEY`.
2. `MAIL_FROM` in the settings file: the sender, in the form `Calendar <name@your-authenticated-domain>`. The domain must be authenticated in Brevo or messages will be rejected or land in spam.

`MAIL_DAILY_LIMIT` (default 300) is the most emails the app will hand to Brevo per day, all recipients together. Keep it below your Brevo plan's daily limit. When the limit is hit, reminders pause and the log says so; they resume the next day.

Rules the app enforces so the sender's reputation stays clean:

- Demo accounts never send email, and no email is ever sent to a demo address.
- A signed-in user can trigger at most `INVITES_PER_USER_PER_HOUR` invitation emails an hour.
- Invitation emails go only to the addresses the owner typed, one email per address.

Check after the first deploy (uses a real Google account, not a demo):

1. Sign in with Google, create an event that starts in 20 minutes, with a **Notification** of 30 minutes before, method email.
2. Within about two minutes your inbox gets "Reminder: ...". The api log shows `reminders: sent=1 failed=0` (counts only, never an address):

```bash
cd /opt/calendar/app
sudo docker compose --env-file /etc/calendar/calendar.env -f compose.prod.yml logs --since 10m api | grep 'reminders:'
```

If `failed=1` appears and nothing arrives, the key or the sender domain is wrong: check Brevo's **Transactional** > **Logs** page.

Leaving `BREVO_API_KEY` empty is allowed: email is then off, reminders are skipped, and the log stays free of addresses.
