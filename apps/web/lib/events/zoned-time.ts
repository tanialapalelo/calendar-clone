/** Wall-clock fields; month is 0-based, like Date. */
export type LocalFields = { y: number; m: number; d: number; hh: number; mm: number; ss: number };

export function isTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock fields an instant has in a zone. */
export function localFieldsInZone(instant: Date, tz: string): LocalFields {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return {
    y: get('year'),
    m: get('month') - 1,
    d: get('day'),
    // Some engines report midnight as 24 even with h23.
    hh: get('hour') % 24,
    mm: get('minute'),
    ss: get('second'),
  };
}

function offsetMs(instant: Date, tz: string): number {
  const f = localFieldsInZone(instant, tz);
  return Date.UTC(f.y, f.m, f.d, f.hh, f.mm, f.ss) - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The UTC instant at which a zone's clock shows the given wall time. A time
 * inside a spring-forward gap (which never happens) lands just after the gap;
 * one that happens twice in the autumn gets its first occurrence.
 */
export function zonedWallTimeToUtc(
  y: number,
  m: number,
  d: number,
  hh: number,
  mm: number,
  ss: number,
  tz: string,
): Date {
  const asUtc = Date.UTC(y, m, d, hh, mm, ss);
  const first = asUtc - offsetMs(new Date(asUtc), tz);
  const second = asUtc - offsetMs(new Date(first), tz);
  return new Date(second);
}
