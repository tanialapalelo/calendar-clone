# Bug hunt findings

A running list of what was found while exercising the app as an end user would
(real browser at desktop and phone sizes, plus scripted API runs against a real
local Postgres) and while reading the code. Each entry says how bad it is, what
was done, and how it was checked.

Severity: **high** loses or corrupts data or breaks a main flow, **medium**
gives wrong results or a broken experience in a common case, **low** is a
rough edge.

Status: **fixed** (with a regression test where an executable contract exists),
**deferred** (with the reason), **not a bug** (looked like one, was not).

## Method

- Local stack: Postgres 16 in a throwaway container, the API built and run from
  `dist`, a stand-in for the Brevo mail API that writes each email to a file.
  Every environment variable was set explicitly, so no real configuration was
  read.
- Browser: drove the main flows as a signed-in demo user at 1280x800, 390x844
  (phone) and 844x390 (phone, landscape). Early passes used the Next dev server;
  the final pass used a **production build** (`next build` and `next start`), so
  the real Content-Security-Policy was in force. The browser's own time zone was
  Asia/Jakarta (UTC+7), a zone with an offset a long way from the server's UTC.
- Two independent review passes by separate agents (desktop flows, and phone
  layout and accessibility) on earlier builds. Their reports were triaged, every
  claim was checked before acting on it, and the ones that did not reproduce are
  listed below.
- API: scripted scenarios (create, edit, delete, split, search, invite) run
  against the live API, then turned into `jest` end-to-end tests when they
  found something.
- Environment comparison: the same series data was read from two API
  instances, one with the host timezone set to UTC and one to New York.
- Code read: recurrence expansion, the events service, reminders, auth, mail,
  and the web hooks and forms behind each flow.

## Findings

### Recurring events

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-01 | high | An occurrence moved to another day or week disappeared from the view it was moved to (after a reload) and was still returned for the view it came from. Exceptions were looked up and filtered by their original date only. | fixed | `recurrence-edits.e2e-spec.ts` (moved in, moved out, series truncated afterwards) |
| BH-02 | medium | A series occurrence that began before the visible window but was still running in it (overnight event, multi-day all-day event seen from day two) was never returned. | fixed | `recurrence-edits.e2e-spec.ts` |
| BH-03 | high | "This and following" copied the whole rule into the new series, so a `COUNT=10` series split after 3 occurrences produced 13. | fixed | `recurrence-edits.e2e-spec.ts` (3 + 7) |
| BH-04 | high | "Edit all events" from one occurrence copied its UTC time of day onto the series. Editing from a summer occurrence moved every winter occurrence by an hour (9:00 became 8:00 in New York). | fixed | `recurrence-edits.e2e-spec.ts` |
| BH-05 | medium | "Delete this and following" on the first occurrence left an empty series behind that still showed up in search; "edit this and following" on the first occurrence did the same. Both are whole-series operations now. | fixed | `recurrence-edits.e2e-spec.ts` |
| BH-06 | medium | Splitting a series truncated the old one and then created the new one with no transaction, so a failure in between left the old series cut short. | fixed (hardening, not reproduced without injecting a fault) | transaction in `updateFollowing` |
| BH-07 | high | Recurring times were only right when the host timezone was UTC. On a host with a DST zone, a series drifted by an hour after each clock change (a daily 02:30 New York series showed at 03:30 after spring forward). Docker images default to UTC, which hid it. | fixed: the API pins `TZ=UTC` at start | `utc-timezone.spec.ts`; same data compared across a UTC and a New York host before the fix |
| BH-15 | high | In the web app, "All events" on an occurrence other than the first sent the edit to the series itself with that occurrence's times. The server took that date as the new start of the series, so editing all events from the fourth Monday deleted the first three weeks. Occurrences are now always addressed as themselves and the server keeps the series' first date. | fixed (web and API) | `target-id.test.ts`, `recurrence-edits.e2e-spec.ts` (earlier weeks kept, new time of day and length applied); reproduced with a script before the fix |
| BH-16 | medium | An all-day series edited from one occurrence ignored a new length in days (making one occurrence three days long changed nothing). | fixed | `recurrence-edits.e2e-spec.ts` |

### Input and data

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-08 | medium | Unknown time zones (`Mars/Phobos`) and invalid recurrence rules (`FREQ=BANANA`, `COUNT=0`, `COUNT=999999999`) were accepted and stored. A series with a bad zone silently became a single event. Hourly and finer rules made views expensive. | fixed: zones must be real, rules must construct, daily to yearly, COUNT at most 50,000 | `event-input.e2e-spec.ts` |
| BH-09 | medium | `meetingUrl` accepted any string, including `javascript:` links, and invitation copies carry it into other people's calendars. | fixed: http(s) only | `event-input.e2e-spec.ts` |
| BH-10 | low | Searching for `%` or `_` matched every event (LIKE wildcards were not escaped). | fixed | `event-input.e2e-spec.ts` |
| BH-11 | low | The same address typed twice (or in different case) in one invitation request sent two emails and made two invitations. | fixed: lower-cased and de-duplicated | `event-input.e2e-spec.ts` |

### Demo and reminders

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-12 | medium | Demo sample events were placed at fixed UTC hours. In Jakarta the standup showed at 4 pm and the yoga class at 1 am; in Los Angeles lunch showed at 4 am. | fixed: the browser's zone is sent, validated, and used for the seed | `demo-seed.spec.ts`, `demo-and-account.e2e-spec.ts`, `DemoButton.test.tsx` |
| BH-13 | medium | A reminder anchored to the end of an event ("10 minutes before it ends") could never be sent. | fixed | `reminders.e2e-spec.ts`, `due-reminders.spec.ts` |
| BH-14 | medium | A sent reminder's record was never cleared, so moving the event to a later time meant no new reminder. | fixed: moving an event clears its records; changing one reminder clears only that one | `reminders.e2e-spec.ts` |
| BH-17 | medium | A new reminder was a popup by default, but nothing ever shows a popup, so a reminder added the obvious way never arrived. The first fix changed `NotificationsEditor`, which no screen renders; the browser walkthrough showed the full-page form (which has its own inline reminder rows) still added a popup. Redone in the form that is used: a new reminder is an email, the popup kind is offered only to a reminder that already is one (labelled "Popup (not delivered)"), and the controls have accessible names and wrap. | fixed | `EventFullscreenForm.test.tsx`; browser |

### Forms and wording

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-18 | medium | Saving an event with no title failed with a generic "Failed to create event" toast (the API requires a title). A title over 200 characters failed the same way. Both forms now save it as "(No title)", as Google Calendar does, and the field stops at 200 characters. | fixed | `title.test.ts` |
| BH-19 | low | A banner said "API is starting up, this takes up to 60 s on the free tier". The app is self-hosted now and that cold start no longer exists. It now says the calendar is taking longer than usual to load. | fixed | copy change only, no executable contract |

### Loading, errors and page load

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-20 | medium | Opening `/events/edit/<id>` for an event that no longer exists (a stale bookmark, a deleted event's link) showed "Loading event" forever. It now says the event could not be found and links back to the calendar. | fixed | `app/events/edit/[id]/page.test.tsx`; browser |
| BH-21 | medium | `/events/new?date=garbage` or an impossible date such as `2026-02-30` crashed the page with the generic error screen (it built a React key from an invalid `Date`). It reads the date the way the calendar does and falls back to today. | fixed | `lib/date.test.ts`; browser |
| BH-22 | medium | When loading events failed (server down, network error) the grid went empty with no message, which looks like having no events. A banner now says so and offers "Try again". | fixed | `useEventsApi.test.tsx`; browser (API stopped, banner shown, API restarted, "Try again" recovered) |
| BH-23 | high | A full page load of the calendar threw React error 418 (hydration mismatch) whenever the visitor's date differed from the server's: every evening in the Americas, every morning in Asia. The server runs in UTC and drew the logo date, the title and the "today" highlight from its own clock. A text difference makes React discard the server HTML; a class difference (the highlight) is kept as the server wrote it, so it could stay on the wrong day. The page's data is fetched by the browser anyway, so it now renders in the browser only. | fixed | `ClientOnly.test.tsx`; browser on the production build, console empty. Found by the production build only: the earlier dev-server walkthrough reached the page by client-side navigation. |
| BH-24 | low | Deleting a calendar that failed did nothing and said nothing. | fixed | `Sidebar.tsx` (toast), no executable contract |

### Forms

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-25 | high | Clicking Save twice created two events. The compact form had no guard, and the full-page form had one that never worked: the page passed a callback that did not return the request's promise, so the form's "saving" flag reset at once. Two clicks 120 ms apart made two events. | fixed | `EventForm.test.tsx` |
| BH-26 | high | Creating a task or appointment from the compact dialog saved it one day early for anyone east of UTC (Dec 19 became Dec 18 in Jakarta). The default end date also made a one-day task two days long. | fixed | `all-day.test.ts`, `all-day-forms.test.tsx` (run in Asia/Jakarta) |
| BH-27 | medium | "More options" in the compact dialog opened the full form with only the date, dropping the title, guests, location and times just typed. They are handed over through `sessionStorage` (not the URL, where a title would reach logs and history); a draft older than two minutes is ignored. | fixed | `draft.test.ts`, `EventForm.test.tsx`; browser |
| BH-28 | medium | The full form seeded every new event with a popup reminder. New events start with no reminder. | fixed | `EventFullscreenForm.test.tsx`; browser |
| BH-29 | medium | Choosing "Weekly on Wednesday" and then moving the start date to Thursday left the rule on Wednesday, so the event's own first day was not part of its series. Same for "Monthly". | fixed | `RecurrencePicker.test.tsx` |
| BH-30 | low | Reopening an event saved as "Monthly" showed "Custom...". The rrule parser returns a bare number for a single `BYMONTHDAY` and the check only accepted an array. | fixed | `RecurrencePicker.test.tsx` |
| BH-31 | low | An all-day event whose last day was before its first passed the form's check and failed on the server with a generic toast. | fixed | `all-day.test.ts` |
| BH-32 | medium | Hiding the only (or last visible) calendar left every event on the grid, because an empty "visible" set meant "show everything". Renaming or recolouring a calendar made every hidden calendar visible again. | fixed | `visibility.test.ts` |

### Views

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-33 | medium | Week view put an all-day event from another time zone on two days (a New York all-day event on Dec 29 also appeared on Dec 30 in Jakarta), and drew a timed event ending at midnight (an 8 pm dinner) as an all-day pill with no time. Day view drew all-day and midnight-crossing events as 24 px blocks at 12 AM, above the 7 AM scroll position. | fixed: all-day events use their own dates and have their own row; timed events stay in the grid, clipped to each day | `week-day-views.test.tsx` (run in Asia/Jakarta) |
| BH-34 | low | The week view's sticky all-day row used a CSS variable nothing defines, so it sat under the day labels. | fixed | `week-day-views.test.tsx`; browser |
| BH-35 | medium | An organizer's own event was drawn declined (struck through, hollow) as soon as one guest declined, because the colour fell back to the first attendee's answer. | fixed | `rsvpVisuals.test.ts` |
| BH-36 | medium | On a phone, month view showed no timed events at all (the chips were hidden below the `sm` breakpoint) while still counting them as shown, so a day with three meetings showed nothing, or "+40" with no chips. | fixed | `month-view.test.tsx`; browser at 500 px |
| BH-37 | medium | The "N more" popover ignored where it was opened, was centred on the screen with no maximum height, so a busy day ran off the bottom (8 of 42 items reachable at 1280x800). It also filtered all-day events by instants rather than dates, disagreeing with the grid. | fixed | `day-popover-position.test.ts`, `month-view.test.tsx` |

### Search, shortcuts and dialogs

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-38 | medium | Clicking a search result for an event outside the month on screen did nothing (the popover only looks in the events already loaded). It now jumps to that day. The "Clear search" button was empty and invisible, and all-day results showed "00:00". | fixed | `CalendarHeader.test.ts`; browser (a March 2027 event found from December 2026) |
| BH-39 | medium | Letter shortcuts (n, w, c, arrows) kept working behind an open dialog, so typing near the Create dialog's tabs changed the calendar behind it. | fixed | `useKeyboardShortcuts.test.tsx` |
| BH-40 | medium | The recurring-event scope dialog and the New and Edit calendar dialogs were plain divs: no dialog role, not labelled, and the calendar dialogs ignored Escape. | fixed | `RecurrenceScopeModal.test.tsx`, `Sidebar.test.tsx`; browser |
| BH-41 | medium | The event popover's edit, delete and close buttons had no accessible names; Escape did not cancel the delete confirmation, which also had no dialog role; a long unbroken title ran out of the card; the popover never showed the event's location (though it was saved) and said "1 guests". | fixed | `EventPopover.test.tsx`; browser |
| BH-42 | low | Month chips, multi-day bars and week blocks were plain divs, and month day cells were `role=button` without being focusable and with buttons inside them, so a keyboard user could not open an event. | fixed | `month-view.test.tsx`, `week-day-views.test.tsx` |
| BH-43 | low | The account button and the search box had no visible keyboard focus; the reminder type, amount, unit and anchor controls had no accessible names; the search box had no `name` (reported by the browser as an autofill issue). | fixed | browser console clean; no executable contract for focus rings |

### Phone and narrow screens

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-44 | medium | At 360 and 390 px the header title ("December 2026") printed over the view switcher. The title now has a row of its own on a phone. | fixed | browser with mobile emulation at 390, 360 and 320 px (no overlap, no horizontal scroll) |
| BH-45 | medium | The sidebar drawer opened on every load and dimmed the calendar, and the desktop sidebar was also rendered inline beside it. The drawer starts closed, the inline sidebar is desktop only, Escape closes the drawer, and a closed drawer or collapsed sidebar is no longer reachable with Tab. | fixed | `CalendarShell.test.tsx`; browser |
| BH-46 | medium | The collapsed sidebar's "+" Create button floated over the first column of the grid and blocked it, on phones and on desktop. It is a button at the bottom right on a phone (its menu opens upward) and has a rail of its own on larger screens. | fixed | browser at 320 to 390 px (mobile emulation) and 1280 px; bounding boxes checked, no overlap |
| BH-47 | medium | The Create dialog was taller than a landscape phone screen with no way to scroll, so Save was cut off. | fixed | browser at 844x390 |
| BH-48 | low | Reminder rows ran off the card at 320 px. | fixed (in the form the app renders, see BH-17) | browser at 320 px: row wraps, nothing past the viewport |

### Calendar export and import

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-49 | high | Exporting a repeating event wrote one copy per occurrence, each with the whole series' rule, so importing the file elsewhere created one repeating series per occurrence (19 daily series and 105 events in two months, from a handful). Each series is now written once, from the series itself. | fixed | `export.test.ts`, `ical.test.ts` |
| BH-50 | high | Export held only what the current view had loaded. It now covers two years either side of today, for the visible calendars. The first version of that fix asked for the whole range in one request, which the API refuses above 366 days (HTTP 400), so nothing downloaded. Caught only in the browser walkthrough, because the unit test mocked the request. The range is now fetched in 360 day windows and the test models the server's cap. | fixed | `export.test.ts`; browser (7 events downloaded, series once with its zone and rule) |
| BH-51 | medium | An all-day event was exported on the wrong day for anyone west of UTC; events had no `DTSTAMP` (required, some apps reject the file); a repeating event was written in UTC and moved an hour after a clock change; long lines were folded by characters and could cut an emoji in two. | fixed | `ical.test.ts` |
| BH-52 | high | Import read `DTSTART;TZID=America/New_York:...` as UTC, so a 10:00 meeting arrived at 10:00 UTC. All-day events with no end date and events using `DURATION` were dropped silently, the toast counted only the survivors, a description containing a backslash and `n` came back as a line break, and importing refreshed the whole calendar after every event. | fixed | `ical.test.ts`, `zoned-time.test.ts`; browser (a New York 09:00 event arrived as 14:00 UTC, a three-day all-day event kept its end, one broken entry was skipped and reported) |

### Server input, search and email (additional)

| ID | Sev | Finding | Status | Verified by |
|---|---|---|---|---|
| BH-53 | medium | A null character (U+0000) in a title, description, location or search query made Postgres fail and the API answer 500. A global pipe now rejects it with 400. Search also ignores spaces around the query (a trailing space returned nothing). | fixed | `no-null-bytes.pipe.spec.ts`, `event-input.e2e-spec.ts` |
| BH-54 | medium | The reminder email gave the start as a raw UTC timestamp (`2026-07-19T12:30:00.000Z`); the invitation email never said when or where the event is. Both now say when, in the event's own zone with the zone named, and where. | fixed | `format-when.spec.ts`, `mailer.service.spec.ts`; `mail.log` of the final run |

## Looked like a bug, was not

- Creating an event from a script that set the title input's value directly
  failed with "title must be longer than or equal to 1 characters". That was
  the test tooling not reaching React state; typing the title for real works.
- The `GET /v1/db-health` route is gone, but nothing references it any more
  (the keep-alive workflow went away with the move to self-hosting).
- Two scheduler end-to-end tests failed once when run with
  `SCHEDULER_ENABLED=false`. They need the scheduler on; with it on they pass.
- `GET /v1/events` with a rule that never matches (`BYMONTHDAY=30;BYMONTH=2`)
  was suspected to be a CPU hazard; it answers in about 45 ms.

- A review agent reported that `/events/new?date=2026-02-30` showed March on
  the main page. It does not: the page falls back to today (tests added). The
  same agent reported the drawer reopening after "Next"; that came from its own
  patched fetch.
- Dev-server-only console errors about the Content-Security-Policy (inline
  scripts and `eval`) are gone on a production build, where the nonce policy is
  the one in force. The production console was empty on every route.

## Not fixed

Each of these was seen or read and left alone on purpose. None loses data.

| Item | Why it is left |
|---|---|
| Recurring events get no reminders | Known and documented. Needs a per-occurrence delivery model (the unique delivery row is per event today). |
| Popup and browser notifications do not exist | The option is now labelled "Popup (not delivered)" and never offered for new reminders. Building it is a feature. |
| Search is hidden below 640 px (`hidden sm:block`), so phone users cannot search | Needs a phone search design (a full-width bar or a header button). Feature work. |
| The Task and Appointment tabs save ordinary events; `isTask` and `isAppointment` are not stored, so the distinction is lost after a reload | Needs a schema decision. Both tabs are labelled as part of the dialog but the data model has no such kinds. |
| Drag to move and resize are not implemented (no handlers exist) | Feature work. Editing times works through the forms. |
| Search returns a repeating series once, not per occurrence, and picking it jumps to the series' first date | Consistent with how the API search is defined. |
| Importing the same `.ics` twice creates the events twice (no `UID` de-duplication); export leaves out moved and cancelled single occurrences | Needs a stored external id. Documented limitation of this first import/export. |
| An accepted invitation to a repeating event gives the recipient a single occurrence; the recipient's RSVP copies are matched to the original by title and start time | Needs an explicit link between the two copies. |
| A calendar's colour does not colour its events (events default to blue unless they have their own colour) | Product decision. |
| The 12 AM slot in week view opens the Create dialog as an all-day event | Midnight is ambiguous in the "has a time" check. Low. |
| An expired session sends you to the sign-in page (verified), but anything half-typed is lost | Would need drafts for every form. The "More options" draft shows one approach. |
| The RSVP page shows no event details and no way home after a bad token; every page other than the calendar has the title "Calendar"; the sign-in page shows its form to a signed-in visitor | Low, cosmetic. |
| The Back button does not step through months (navigation uses `router.replace`); saving from the edit page returns to today rather than the event's date | Deliberate or cosmetic; a product call. |
| No `prefers-reduced-motion` handling; some tap targets are under 44 px; contrast of a few dark-mode controls (RSVP buttons, "More Options", the privacy link) | Needs a design pass over the whole app, not a one-line fix. |
| `CustomRecurrenceDialog` ignores the rule it is opened with | Read in the source, not reproduced in the browser. |
| `NotificationsEditor.tsx` and its test are not used by any screen | Left in place; removing a component is a separate cleanup. |
| A 404 versus 403 answer reveals whether an event id exists | Known and minor; ids are unguessable. |

## Small additions beyond bug fixes

Listed so they can be reviewed as the feature work they are:

- The event popover shows the event's location (BH-41).
- On phones the Create button is at the bottom right (BH-46).
- Reminder and invitation emails say when and where (BH-54).
- "(No title)" for untitled events (BH-18).

## What was not tested

- Google sign-in (needs real OAuth credentials, which were out of bounds) and
  real email delivery (the mail API was a local stand-in; the request bodies
  were read, not delivered).
- Anything on the VPS, nginx, DNS, Cloudflare or R2, and the deployment scripts'
  docker tests (`scripts/tests/run.sh`): no deploy or infrastructure file was
  changed.
- Other browsers than Chromium, and other time zones in a real browser (the
  browser ran in Asia/Jakarta). Time zone behaviour is covered by unit tests run
  under `TZ=UTC`, `Asia/Jakarta` and `America/Los_Angeles`, and by API tests with
  New York and Jakarta events.
- Drag, resize and popup notifications, which do not exist.

## Verification

Run on the final commit:

| Check | Result |
|---|---|
| `pnpm -C apps/web typecheck` | clean |
| `pnpm -C apps/web lint` | exit 0 |
| `pnpm -C apps/web test` | 162 passed, in each of `TZ=UTC`, `TZ=Asia/Jakarta`, `TZ=America/Los_Angeles` |
| `pnpm -C apps/web build` (production) | succeeds |
| `tsc --noEmit` in `apps/api` | clean |
| `pnpm -C apps/api lint` | exit 0 |
| `pnpm -C apps/api test` (unit) | 18 suites, 99 passed |
| API end to end (real Postgres, scheduler on, `TZ=UTC`) | 9 suites, 112 passed |

Browser walkthrough on the production build (real Content-Security-Policy),
console empty at the end of each step unless noted:

- Sign in with the demo account; the sample events are at sensible local hours.
- Compact create dialog; "More options" keeps title and location; save a weekly
  series; "All events" from the second occurrence keeps all four; the popover
  shows the location.
- Untitled save; all-day task stored on the day chosen; hide and show the only
  calendar.
- Search, including an event months away (jumps to its month).
- Month, week, day and year views; keyboard shortcuts.
- Delete with Escape cancelling the confirmation, then confirming.
- Export (series once, with its zone and rule) and import (zone honoured,
  all-day kept, a broken entry skipped and reported).
- API stopped: banner with "Try again", which recovers once the API is back.
  Signed out in the background: the next action lands on the sign-in page.
- Full page load of `/`, `/login`, `/privacy`, `/events/new`, an unknown
  `/events/edit/<id>` and an unknown invitation token.
- 1280x800, 844x390 (landscape phone), and mobile emulation at 390, 360 and
  320 px: header, drawer (closed on load, Escape closes it), Create button and
  menu, Create dialog scrolling, reminder row.
