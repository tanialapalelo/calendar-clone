import { demoEvents } from './demo-seed';

/** Wall-clock hour (0-23) and calendar date of an instant in a zone. */
function localHour(d: Date, tz: string): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(d),
  );
}
function localDate(d: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
}

describe('demoEvents', () => {
  // 01:10 on 19 Dec in Jakarta is still 18 Dec in UTC and in Los Angeles.
  const now = new Date('2026-12-18T18:10:00.000Z');

  it.each(['UTC', 'Asia/Jakarta', 'America/Los_Angeles', 'Pacific/Auckland'])(
    'places events at sensible local hours in %s',
    (tz) => {
      const byTitle = Object.fromEntries(
        demoEvents(now, tz).map((e) => [e.title, e]),
      );
      expect(localHour(byTitle['Team standup'].startAt, tz)).toBe(9);
      expect(localHour(byTitle['Lunch with Sam'].startAt, tz)).toBe(12);
      expect(localHour(byTitle['Dentist'].startAt, tz)).toBe(15);
      expect(localHour(byTitle['Project review'].startAt, tz)).toBe(10);
      expect(localHour(byTitle['Yoga class'].startAt, tz)).toBe(18);
    },
  );

  it('counts days from the visitor local today, not from UTC', () => {
    // Local today is 19 Dec in Jakarta and 18 Dec in Los Angeles.
    const jakarta = demoEvents(now, 'Asia/Jakarta');
    const la = demoEvents(now, 'America/Los_Angeles');
    expect(localDate(jakarta[0].startAt, 'Asia/Jakarta')).toBe('2026-12-19');
    expect(localDate(la[0].startAt, 'America/Los_Angeles')).toBe('2026-12-18');
  });

  it('keeps the wall-clock hour across a daylight-saving change', () => {
    // Late October: a week out crosses the US fall-back date.
    const tz = 'America/New_York';
    const events = demoEvents(new Date('2026-10-31T12:00:00.000Z'), tz);
    const plan = events.find((e) => e.title === 'Plan the week')!;
    expect(localHour(plan.startAt, tz)).toBe(9);
  });

  it('falls back to UTC when no zone is given', () => {
    const events = demoEvents(now);
    expect(new Date(events[0].startAt).getUTCHours()).toBe(9);
  });

  it('ends every event after it starts', () => {
    for (const e of demoEvents(now, 'Asia/Jakarta')) {
      expect(e.endAt.getTime()).toBeGreaterThan(e.startAt.getTime());
    }
  });
});
