# Project agent memory

This file is the project's committed home for project-intrinsic agent knowledge: build, test, release, architecture, and sharp-edge notes that should travel with the code.

## Shape

- Turborepo + pnpm 10.17.1 (use exactly this): `apps/web` (Next.js 16, App Router) and `apps/api` (NestJS 11, Prisma 6, Postgres). Production is self-hosted on a VPS; the overview and known residual risks are in `DEPLOYMENT.md`, the copy-paste steps in `docs/runbooks/`.
- Production serves web and API on ONE host: nginx sends `/v1/*` to the API and the rest to web. The API sets the session cookie itself (`__Host-` prefix in production, so it only works over https). The API refuses to boot in production on a weak `JWT_SECRET` or non-https origins (`apps/api/src/common/config/production-config.ts`).
- Sign-in is Google only plus per-visit demo accounts (`User.isDemo`, `demo-*@demo.invalid`). There are no passwords, so no password reset. The mailer never sends to `.invalid` or `.local` addresses.

## Test and check commands

- Web: `pnpm -C apps/web test`, `typecheck`, `lint`. After deleting or renaming a route, `rm -rf apps/web/.next` or typecheck fails on stale generated types.
- API unit: `pnpm -C apps/api test`. API e2e needs a Postgres with migrations applied and the variables exported in the shell (`DATABASE_URL`, `JWT_SECRET`, `TZ=UTC`); then run `npx jest --config ./test/jest-e2e.json --runInBand` from `apps/api` (the `test:e2e` script wants a `.env.test` file via dotenv-cli).
- Deployment scripts: `scripts/tests/run.sh` (needs docker: real Postgres for restore, real nginx 1.24 for the site config) and `shellcheck -x -P SCRIPTDIR scripts/*.sh scripts/tests/*.sh`. CI runs both.
- `apps/api` lint is non-mutating; use `pnpm -C apps/api lint:fix` to fix.

## Sharp edges

- Docker: do not use `pnpm deploy` for the runtime image. Its output has no workspace file, so pnpm skips the install scripts that download the Prisma engines and generate the client. The API Dockerfile runs `pnpm install --prod` inside the workspace layout instead. The Prisma CLI is a production dependency because migrations run from the api image: `node node_modules/prisma/build/index.js migrate deploy --schema prisma/schema.prisma`.
- Docker Desktop's BuildKit can fail with "snapshot ... does not exist"; `docker build --no-cache` gets past it.
- `pnpm-workspace.yaml` `overrides` pin `effect` and `deepmerge-ts` above advisory ranges pulled in by the Prisma CLI. Prisma 7 is deliberately not adopted (Dependabot ignores the major bump).
- nginx (`deploy/nginx/calendar.conf.example`): `map` values accept only NAMED regex captures; a location that sets any `add_header` drops the server-level ones; every name starts with `calclone_` because the server is shared; nginx 1.24 needs `listen 443 ssl http2;`.
- Migrations only move forward and a rollback runs old code on the new schema, so keep each release's migrations additive (`docs/runbooks/deploy.md`).
- Reminder emails are at most once: a unique `EventReminderDelivery` row is claimed before sending, and a Postgres lease (`SchedulerLock`) keeps one API instance ticking. Browser reminders are separate: `useReminders` shows them while the calendar is open in a tab. Rate-limit and daily-email counters are in memory and reset on restart.
- Recurrence expansion reads wall-clock fields with local getters, so it is only right under `TZ=UTC`; `apps/api/src/main.ts` pins it. Keep it pinned. A series' time is stored in its own zone (`recurrenceTimeZone`) and applied in that zone on edit.
- Events leave the API only through `presentEvent` (`apps/api/src/events/access.ts`): it decides what a reader, a free/busy viewer or a guest may see. A new endpoint that returns events goes through it, and a new event field needs a decision there.
- Do not use `getTimezoneOffset` from date-fns-tz for an instant: it reads the date as a wall-clock time in the zone and is hours off around a clock change. `toLocalNaiveInTz` is right.
- Deleting puts an event in the trash (`deletedAt`), so every query for live events filters on it. `purge` removes it after 30 days.
- Event descriptions are HTML from other people. Show them only through `descriptionHtml` (`apps/web/lib/events/sanitize-html.ts`).
- After a change that adds or removes events outside the grid (calendars, imports, the edit page), call `announceChange()` or the grid stays stale.
- The events list endpoint refuses a window over 366 days. A client that wants more asks in pieces (see `apps/web/lib/events/export.ts`).
- The calendar page renders in the browser only (`ClientOnly`): the server's clock is UTC, so a "today" rendered on the server disagrees with the visitor's. Web tests that depend on the zone set `process.env.TZ` in `beforeAll`; after touching date code run the suite under `TZ=UTC`, `Asia/Jakarta` and `America/Los_Angeles`.
- Check web changes in a production build (`next build --webpack`, then `next start`) as well as `next dev`: the dev server hides CSP and hydration errors, and mocked unit tests hid two bugs that only a browser run showed. `next dev` writes an untracked `apps/web/AGENTS.md`; do not commit it.
- Never log addresses, cookies, headers, query strings or invitation tokens: use the pino setup in `apps/api/src/common/logging/` and `sanitizePath`. Optional Sentry events go through `scrubSentryEvent`.
- Web CSP is a per-request nonce set in `apps/web/proxy.ts`, so the root layout is dynamic. Turn off Cloudflare Rocket Loader and email obfuscation for the host or they break it.
- The location field calls OpenStreetMap Nominatim from the browser (allowed in the CSP, disclosed on `/privacy`). Add any new third-party call to both.

## Conventions

- Commit messages and docs use no em dashes and no AI co-author or attribution footers.
- Real secrets, addresses and tokens never go in the repository; examples use the `CHANGE_ME` placeholder, which `scripts/deploy.sh` refuses to run with.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.
