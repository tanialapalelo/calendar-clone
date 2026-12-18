import { apiEventToCalendarEvent, type ApiEvent } from '@/lib/api/events';

/** How far either side of today an export reaches. */
const EXPORT_YEARS = 2;

/**
 * The API refuses a list request that spans more than 366 days, so the export
 * range is asked for in pieces a little shorter than that.
 */
const WINDOW_DAYS = 360;
const DAY_MS = 86_400_000;

function windows(from: Date, to: Date): { from: Date; to: Date }[] {
  const out: { from: Date; to: Date }[] = [];
  for (let start = from.getTime(); start < to.getTime(); start += WINDOW_DAYS * DAY_MS) {
    out.push({
      from: new Date(start),
      to: new Date(Math.min(start + WINDOW_DAYS * DAY_MS, to.getTime())),
    });
  }
  return out;
}

type Deps = {
  list: (range: { from: Date; to: Date }) => Promise<ApiEvent[]>;
  get: (id: string) => Promise<ApiEvent>;
  isVisible: (ev: CalendarEvent) => boolean;
  email?: string;
  now?: Date;
};

/**
 * The events to write to an .ics file: everything from two years back to two
 * years ahead (not just the month on screen), with each repeating series
 * listed once, from the series itself. The calendar view lists a series as one
 * entry per occurrence; writing those out would make an importer create one
 * repeating series per occurrence.
 *
 * Changes made to single occurrences (moved or cancelled) are not exported.
 */
export async function collectEventsForExport(
  deps: Deps,
): Promise<{ events: CalendarEvent[]; failedSeries: number }> {
  const now = deps.now ?? new Date();
  const from = new Date(now);
  from.setUTCFullYear(from.getUTCFullYear() - EXPORT_YEARS);
  const to = new Date(now);
  to.setUTCFullYear(to.getUTCFullYear() + EXPORT_YEARS);

  // An event that crosses from one window into the next comes back from both.
  const byId = new Map<string, ApiEvent>();
  for (const batch of await Promise.all(windows(from, to).map((w) => deps.list(w)))) {
    for (const e of batch) byId.set(e.id, e);
  }
  const listed = [...byId.values()]
    .map((e) => apiEventToCalendarEvent(e, deps.email))
    .filter(deps.isVisible);

  const single: CalendarEvent[] = [];
  const seriesIds: string[] = [];
  for (const ev of listed) {
    if (ev.isRecurringInstance && ev.recurringEventId) {
      if (!seriesIds.includes(ev.recurringEventId)) seriesIds.push(ev.recurringEventId);
    } else {
      single.push(ev);
    }
  }

  let failedSeries = 0;
  const series: CalendarEvent[] = [];
  const results = await Promise.allSettled(seriesIds.map((id) => deps.get(id)));
  for (const r of results) {
    if (r.status === 'fulfilled') series.push(apiEventToCalendarEvent(r.value, deps.email));
    else failedSeries++;
  }

  return { events: [...single, ...series], failedSeries };
}
