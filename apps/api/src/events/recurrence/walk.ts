/**
 * Walks a repeat rule between two dates.
 *
 * The rrule library only checks its end date when it finds a match, so a rule
 * that never matches (30 February) is searched up to the year 9999 and the
 * API stands still for everyone meanwhile. This walk stops at `last` whatever
 * the rule says, and skips straight to `from` when there is no COUNT.
 *
 * It covers the rule parts the API accepts (see IsRecurrenceRule). walk.spec.ts
 * compares it with the library on thousands of random rules.
 */
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const DAY_MS = 86_400_000;

type Rule = {
  freq: string;
  interval: number;
  count: number;
  until: Date | null;
  weekStart: number;
  months: number[];
  monthDays: number[];
  /** nth 0 means every such weekday. */
  weekdays: { day: number; nth: number }[];
  positions: number[];
};

const dayNumber = (y: number, m: number, d: number) =>
  Math.floor(Date.UTC(y, m, d) / DAY_MS);
/** 1 January 1970 was a Thursday. */
const weekdayOf = (n: number) => (((n + 4) % 7) + 7) % 7;

function parseUntil(value: string): Date {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)Z?)?$/.exec(value);
  if (!m) throw new Error('Invalid UNTIL');
  // A date alone includes that whole day.
  if (!m[4]) return new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59);
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  return new Date(y, mo - 1, d, h, mi, s);
}

function parse(ruleOnly: string): Rule {
  const parts = new Map(
    ruleOnly
      .split(';')
      .filter(Boolean)
      .map((p) => p.toUpperCase().split('=') as [string, string]),
  );
  const numbers = (key: string) =>
    (parts.get(key) ?? '').split(',').filter(Boolean).map(Number);
  const until = parts.get('UNTIL');
  return {
    freq: parts.get('FREQ') ?? '',
    interval: Math.max(1, Number(parts.get('INTERVAL') ?? 1)),
    count: parts.has('COUNT') ? Number(parts.get('COUNT')) : Infinity,
    until: until ? parseUntil(until) : null,
    weekStart: Math.max(0, WEEKDAYS.indexOf(parts.get('WKST') ?? 'MO')),
    months: numbers('BYMONTH'),
    monthDays: numbers('BYMONTHDAY'),
    weekdays: (parts.get('BYDAY') ?? '')
      .split(',')
      .filter(Boolean)
      .map((v) => ({
        day: WEEKDAYS.indexOf(v.slice(-2)),
        nth: Number(v.slice(0, -2) || 0),
      })),
    positions: numbers('BYSETPOS'),
  };
}

/** The occurrences in [from, last], in order, at most `max` of them. */
export function walkRule(
  ruleOnly: string,
  start: Date,
  from: Date,
  last: Date,
  max: number,
): Date[] {
  const rule = parse(ruleOnly);
  const stop = rule.until && rule.until < last ? rule.until : last;
  const out: Date[] = [];
  if (stop < start || max <= 0) return out;

  const first = dayNumber(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  );
  const stopDay = dayNumber(
    stop.getFullYear(),
    stop.getMonth(),
    stop.getDate(),
  );
  // Without BYDAY or BYMONTHDAY the first date says which day it is.
  let { months, monthDays, weekdays } = rule;
  if (weekdays.length === 0 && monthDays.length === 0) {
    if (rule.freq === 'WEEKLY') weekdays = [{ day: weekdayOf(first), nth: 0 }];
    if (rule.freq === 'MONTHLY' || rule.freq === 'YEARLY')
      monthDays = [start.getDate()];
    if (rule.freq === 'YEARLY' && months.length === 0)
      months = [start.getMonth() + 1];
  }

  /** Days in [a, b) that match. `nth` counts within that same span. */
  const matching = (a: number, b: number, useNth: boolean): number[] => {
    const days: number[] = [];
    for (let n = a; n < b; n += 1) {
      const wd = weekdayOf(n);
      if (weekdays.length > 0) {
        const fits = weekdays.some(
          (w) =>
            w.day === wd &&
            (!useNth ||
              w.nth === 0 ||
              w.nth === Math.floor((n - a) / 7) + 1 ||
              w.nth === -(Math.floor((b - 1 - n) / 7) + 1)),
        );
        if (!fits) continue;
      }
      if (months.length > 0 || monthDays.length > 0) {
        const d = new Date(n * DAY_MS);
        const month = d.getUTCMonth();
        if (months.length > 0 && !months.includes(month + 1)) continue;
        if (monthDays.length > 0) {
          const day = d.getUTCDate();
          const length = new Date(
            Date.UTC(d.getUTCFullYear(), month + 1, 0),
          ).getUTCDate();
          if (!monthDays.includes(day) && !monthDays.includes(day - length - 1))
            continue;
        }
      }
      days.push(n);
    }
    return days;
  };

  const y0 = start.getFullYear();
  const m0 = start.getMonth();
  const week0 = first - ((weekdayOf(first) - rule.weekStart + 7) % 7);
  /** First day and matching days of the i-th period. */
  const period = (i: number): { begin: number; days: () => number[] } => {
    const step = i * rule.interval;
    switch (rule.freq) {
      case 'DAILY': {
        const n = first + step;
        return { begin: n, days: () => matching(n, n + 1, false) };
      }
      case 'WEEKLY': {
        const n = week0 + step * 7;
        return { begin: n, days: () => matching(n, n + 7, false) };
      }
      case 'MONTHLY': {
        const a = dayNumber(y0, m0 + step, 1);
        const b = dayNumber(y0, m0 + step + 1, 1);
        return { begin: a, days: () => matching(a, b, true) };
      }
      case 'YEARLY': {
        const a = dayNumber(y0 + step, 0, 1);
        return {
          begin: a,
          days: () =>
            months.length === 0
              ? matching(a, dayNumber(y0 + step + 1, 0, 1), true)
              : [...new Set(months)]
                  .sort((x, y) => x - y)
                  .flatMap((m) =>
                    matching(
                      dayNumber(y0 + step, m - 1, 1),
                      dayNumber(y0 + step, m, 1),
                      true,
                    ),
                  ),
        };
      }
      default:
        throw new Error('Unsupported FREQ');
    }
  };

  // Every earlier occurrence has to be counted only when there is a COUNT.
  let i = 0;
  if (rule.count === Infinity && from > start) {
    const ahead =
      dayNumber(from.getFullYear(), from.getMonth(), from.getDate()) - first;
    const longest = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[
      rule.freq
    ];
    if (longest)
      i = Math.max(0, Math.floor(ahead / (longest * rule.interval)) - 1);
  }

  let seen = 0;
  for (; ; i += 1) {
    const { begin, days } = period(i);
    if (begin > stopDay) return out;
    let found = days();
    if (rule.positions.length > 0) {
      const all = found;
      const picked = rule.positions.map((p) =>
        p > 0 ? all[p - 1] : all[all.length + p],
      );
      found = [...new Set(picked)]
        .filter((n) => n !== undefined)
        .sort((a, b) => a - b);
    }
    for (const n of found) {
      const day = new Date(n * DAY_MS);
      const at = new Date(
        day.getUTCFullYear(),
        day.getUTCMonth(),
        day.getUTCDate(),
        start.getHours(),
        start.getMinutes(),
        start.getSeconds(),
        start.getMilliseconds(),
      );
      if (at < start) continue;
      if (at > stop) return out;
      seen += 1;
      if (seen > rule.count) return out;
      if (at >= from) {
        out.push(at);
        if (out.length >= max) return out;
      }
    }
  }
}
