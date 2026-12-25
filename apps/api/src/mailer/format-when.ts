export type EventWhen = {
  startAt: Date;
  endAt: Date;
  allDay?: boolean | null;
  /** All-day events: UTC-midnight dates; endDate is exclusive. */
  startDate?: Date | null;
  endDate?: Date | null;
  timeZone?: string | null;
};

const DAY: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
};
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

function usableZone(tz: string | null | undefined): string {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

/** Newer ICU puts a narrow no-break space before AM/PM; mail clients show it badly. */
const plain = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ');

/**
 * A readable "when" line for emails, in the event's own time zone. Emails go to
 * people who may be in another zone, so the zone is always named.
 */
export function formatEventWhen(ev: EventWhen): string {
  if (ev.allDay && ev.startDate) {
    const day = new Intl.DateTimeFormat('en-US', { ...DAY, timeZone: 'UTC' });
    const first = ev.startDate;
    let last = ev.endDate ? new Date(ev.endDate.getTime() - 86_400_000) : first;
    if (last.getTime() < first.getTime()) last = first;
    return last.getTime() === first.getTime()
      ? `${day.format(first)} (all day)`
      : `${day.format(first)} to ${day.format(last)} (all day)`;
  }

  const tz = usableZone(ev.timeZone);
  const day = new Intl.DateTimeFormat('en-US', { ...DAY, timeZone: tz });
  const time = new Intl.DateTimeFormat('en-US', { ...TIME, timeZone: tz });
  const sameDay = day.format(ev.startAt) === day.format(ev.endAt);
  const out = sameDay
    ? `${day.format(ev.startAt)}, ${time.format(ev.startAt)} to ${time.format(ev.endAt)} (${tz})`
    : `${day.format(ev.startAt)}, ${time.format(ev.startAt)} to ${day.format(ev.endAt)}, ${time.format(ev.endAt)} (${tz})`;
  return plain(out);
}
