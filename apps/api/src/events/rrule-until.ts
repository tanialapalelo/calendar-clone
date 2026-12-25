import { toLocalNaiveInTz } from './recurrence/date-utils';

function formatUntilUtc(d: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');

  return [
    d.getUTCFullYear(),
    pad(d.getUTCMonth() + 1),
    pad(d.getUTCDate()),
    'T',
    pad(d.getUTCHours()),
    pad(d.getUTCMinutes()),
    pad(d.getUTCSeconds()),
    'Z',
  ].join('');
}

function formatUntilFloating(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${y}${m}${day}T${hh}${mm}${ss}`;
}

export function withUntil(ruleOnly: string, untilUtc: Date) {
  return `${withoutUntil(ruleOnly)};UNTIL=${formatUntilUtc(untilUtc)}`;
}

export function withUntilFloating(ruleOnly: string, untilLocal: Date) {
  return `${withoutUntil(ruleOnly)};UNTIL=${formatUntilFloating(untilLocal)}`;
}

function withoutUntil(ruleOnly: string) {
  return ruleOnly
    .split(';')
    .filter((part) => !/^UNTIL=/i.test(part))
    .join(';');
}

/**
 * The rule with its end date in the series' own wall-clock time, which is how
 * rules are walked. A timed UNTIL is stored in UTC; an all-day one is a date
 * and stays as it is.
 */
export function withLocalUntil(ruleOnly: string, tz: string, allDay: boolean) {
  if (allDay) return ruleOnly;
  return ruleOnly.replace(
    /UNTIL=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/i,
    (_m, y: string, mo: string, d: string, h: string, mi: string, s: string) =>
      `UNTIL=${formatUntilFloating(
        toLocalNaiveInTz(new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`), tz),
      )}`,
  );
}

/** Return a rule string with COUNT removed (helps when truncating series). */
export function withoutCount(ruleOnly: string) {
  return ruleOnly.replace(/;?COUNT=\d+/i, '');
}
