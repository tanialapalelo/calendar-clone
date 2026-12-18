const DAY_MS = 86_400_000;

/**
 * The fields an all-day event is saved with, for the days firstDay..lastDay
 * (inclusive, "YYYY-MM-DD" as typed into a date input).
 *
 * The instants are UTC midnights so the date never depends on the browser's
 * zone: building them from local midnight and reading the date back off the ISO
 * string gives the previous day anywhere east of UTC. endDate is exclusive.
 */
export function allDayFields(firstDay: string, lastDayInclusive: string) {
  const first = Date.parse(`${firstDay}T00:00:00.000Z`);
  if (Number.isNaN(first)) throw new RangeError(`Invalid date: ${firstDay}`);
  let last = Date.parse(`${lastDayInclusive}T00:00:00.000Z`);
  if (Number.isNaN(last) || last < first) last = first;
  const endExclusive = new Date(last + DAY_MS);
  return {
    startDate: firstDay,
    endDate: endExclusive.toISOString().slice(0, 10),
    start: new Date(first).toISOString(),
    end: endExclusive.toISOString(),
  };
}

/**
 * True when an all-day event's last day is before its first. Both are local
 * `YYYY-MM-DD...` strings, so comparing the date part as text is enough and
 * does not depend on the time zone.
 */
export function allDayEndsBeforeStart(start: string, end: string): boolean {
  return end.slice(0, 10) < start.slice(0, 10);
}
