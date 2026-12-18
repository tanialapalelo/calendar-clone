import { formatEventWhen } from './format-when';

const d = (s: string) => new Date(s);

describe('formatEventWhen', () => {
  it('shows a timed event in its own time zone, with the zone named', () => {
    expect(
      formatEventWhen({
        startAt: d('2026-07-19T12:30:00.000Z'),
        endAt: d('2026-07-19T13:30:00.000Z'),
        timeZone: 'Asia/Jakarta',
      }),
    ).toBe('Sun, Jul 19, 2026, 7:30 PM to 8:30 PM (Asia/Jakarta)');
  });

  it('shows both days when an event crosses midnight', () => {
    expect(
      formatEventWhen({
        startAt: d('2026-07-19T22:00:00.000Z'),
        endAt: d('2026-07-20T02:00:00.000Z'),
        timeZone: 'UTC',
      }),
    ).toBe('Sun, Jul 19, 2026, 10:00 PM to Mon, Jul 20, 2026, 2:00 AM (UTC)');
  });

  it('falls back to UTC for a missing or unknown zone', () => {
    const base = {
      startAt: d('2026-07-19T12:30:00.000Z'),
      endAt: d('2026-07-19T13:00:00.000Z'),
    };
    expect(formatEventWhen({ ...base, timeZone: null })).toContain('(UTC)');
    expect(formatEventWhen({ ...base, timeZone: 'Mars/Phobos' })).toContain(
      '(UTC)',
    );
  });

  it('shows an all-day event by its dates, not by instants', () => {
    expect(
      formatEventWhen({
        startAt: d('2026-12-24T17:00:00.000Z'),
        endAt: d('2026-12-25T17:00:00.000Z'),
        allDay: true,
        startDate: d('2026-12-25'),
        endDate: d('2026-12-26'), // exclusive
        timeZone: 'Asia/Jakarta',
      }),
    ).toBe('Fri, Dec 25, 2026 (all day)');
  });

  it('shows the last day of a multi-day all-day event, not the exclusive end', () => {
    expect(
      formatEventWhen({
        startAt: d('2026-12-24T00:00:00.000Z'),
        endAt: d('2026-12-27T00:00:00.000Z'),
        allDay: true,
        startDate: d('2026-12-24'),
        endDate: d('2026-12-27'),
        timeZone: 'UTC',
      }),
    ).toBe('Thu, Dec 24, 2026 to Sat, Dec 26, 2026 (all day)');
  });

  it('uses plain spaces, never the narrow no-break space newer ICU puts before AM and PM', () => {
    const out = formatEventWhen({
      startAt: d('2026-07-19T12:30:00.000Z'),
      endAt: d('2026-07-19T13:30:00.000Z'),
      timeZone: 'UTC',
    });
    expect(out).not.toMatch(/[\u202f\u00a0]/);
  });
});
