import { fromZonedTime } from 'date-fns-tz';
import { toLocalNaiveInTz } from '../events/recurrence/date-utils';

/** Weekly hours: weekday number (0 = Sunday) to the ranges that can be booked. */
export type Availability = Record<string, { start: string; end: string }[]>;

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function minutesOf(time: string): number | null {
  if (time === '24:00') return 1440;
  const m = TIME.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function isAvailability(value: unknown): value is Availability {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(
    ([day, ranges]) =>
      /^[0-6]$/.test(day) &&
      Array.isArray(ranges) &&
      ranges.length <= 5 &&
      ranges.every((r: unknown) => {
        if (!r || typeof r !== 'object') return false;
        const { start, end, ...rest } = r as Record<string, unknown>;
        if (Object.keys(rest).length > 0) return false;
        if (typeof start !== 'string' || typeof end !== 'string') return false;
        const a = minutesOf(start);
        const b = minutesOf(end);
        return a !== null && b !== null && a < b;
      }),
  );
}

export type SlotRules = {
  timeZone: string;
  availability: Availability;
  durationMin: number;
  bufferMin: number;
  minNoticeMin: number;
  maxDaysAhead: number;
};

/**
 * Start times that can be booked in [from, to). Hours are wall-clock hours in
 * the owner's zone, so 9:00 stays 9:00 when daylight saving changes.
 */
export function openSlots(
  rules: SlotRules,
  busy: { start: Date; end: Date }[],
  from: Date,
  to: Date,
  now: Date,
): Date[] {
  const MIN = 60_000;
  const earliest = Math.max(
    from.getTime(),
    now.getTime() + rules.minNoticeMin * MIN,
  );
  const latest = Math.min(
    to.getTime(),
    now.getTime() + rules.maxDaysAhead * 1440 * MIN,
  );
  if (earliest >= latest) return [];
  const out = new Set<number>();
  const first = toLocalNaiveInTz(new Date(earliest), rules.timeZone);
  for (let i = 0; ; i += 1) {
    const day = new Date(
      first.getFullYear(),
      first.getMonth(),
      first.getDate() + i,
    );
    if (fromZonedTime(day, rules.timeZone).getTime() >= latest) break;
    for (const range of rules.availability[String(day.getDay())] ?? []) {
      const end = minutesOf(range.end)!;
      const step = rules.durationMin + rules.bufferMin;
      for (
        let m = minutesOf(range.start)!;
        m + rules.durationMin <= end;
        m += step
      ) {
        const start = fromZonedTime(
          new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m),
          rules.timeZone,
        ).getTime();
        if (start < earliest || start >= latest) continue;
        const stop = start + rules.durationMin * MIN;
        const pad = rules.bufferMin * MIN;
        const free = busy.every(
          (b) =>
            b.end.getTime() + pad <= start || b.start.getTime() >= stop + pad,
        );
        if (free) out.add(start);
      }
    }
  }
  return [...out].sort((a, b) => a - b).map((t) => new Date(t));
}
