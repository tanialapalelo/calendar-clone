import { describe, expect, it } from 'vitest';
import { hoursError } from '@/lib/booking';
import { dueReminders, remindersOf } from '@/lib/hooks/useReminders';
import { changeInput, guestsChanged, scopesFor } from './change-input';
import { describeReminder, formatWhen } from './format-when';
import { overlaps, suggestTimes } from './free-slots';
import { layoutMonthWeek } from './month-lanes';
import { atMinutes, moveByDays, moveTo } from './move';
import { descriptionHtml, sanitizeHtml } from './sanitize-html';

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);
const event = (over: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({
    id: 'e1',
    title: 'Event',
    start: at(22, 9).toISOString(),
    end: at(22, 10).toISOString(),
    allDay: false,
    color: '',
    calendarId: 'c1',
    ...over,
  }) as CalendarEvent;

describe('sanitizeHtml', () => {
  it.each([
    ['<img src=x onerror=alert(1)>', ''],
    ['<script>alert(1)</script>ok', 'ok'],
    ['<svg><script>alert(1)</script></svg>ok', 'ok'],
    ['<a href="javascript:alert(1)">x</a>', 'x'],
    ['<a href=" java\nscript:alert(1)">x</a>', 'x'],
    ['<a href="data:text/html,x">x</a>', 'x'],
    ['<b onclick="alert(1)" style="position:fixed">x</b>', '<b>x</b>'],
    ['<h1>Title</h1>', 'Title'],
    ['<iframe src="https://example.com"></iframe>', ''],
  ])('%s', (dirty, clean) => {
    expect(sanitizeHtml(dirty)).toBe(clean);
  });

  it('opens links in a new tab without handing over the page', () => {
    expect(sanitizeHtml('<a href="https://example.com/a">x</a>')).toBe(
      '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  it('keeps line breaks of plain text and escapes it', () => {
    expect(descriptionHtml('a < b\nc')).toBe('a &lt; b<br>c');
  });
});

describe('moving events', () => {
  it('moves an all-day event by days on its own dates', () => {
    const ev = event({ allDay: true, startDate: '2026-12-30', endDate: '2027-01-01' });
    expect(moveByDays(ev, 3)).toMatchObject({ startDate: '2027-01-02', endDate: '2027-01-04' });
  });

  it('keeps the time of day and the length', () => {
    expect(moveByDays(event(), -2).start).toBe(at(20, 9).toISOString());
    expect(moveTo(event(), at(25, 14)).end).toBe(at(25, 15).toISOString());
    expect(atMinutes(at(22, 0), 555)).toEqual(at(22, 9, 15));
  });
});

describe('free times', () => {
  const busy = [{ start: at(22, 9).toISOString(), end: at(22, 11).toISOString() }];
  it('touching is not overlapping', () => {
    expect(overlaps(busy, at(22, 11), at(22, 12))).toBe(false);
    expect(overlaps(busy, at(22, 10, 59), at(22, 12))).toBe(true);
  });

  it('suggests weekday office hours nobody is busy, never in the past', () => {
    const found = suggestTimes(busy, at(22, 8), 60);
    expect(found[0]).toEqual(at(22, 11));
    expect(found).toHaveLength(4);
    // Dec 26 and 27 are a weekend.
    const late = suggestTimes([], at(25, 17, 30), 60);
    expect(late[0]).toEqual(at(28, 9));
  });
});

describe('formatWhen', () => {
  const now = at(1, 0);
  it('covers one day, two days and all-day spans', () => {
    expect(formatWhen(event(), '12h', now)).toBe('Tuesday, December 22 · 9:00am – 10:00am');
    expect(formatWhen(event({ end: at(23, 1).toISOString() }), '24h', now)).toBe(
      'Tuesday, December 22, 09:00 – Wednesday, December 23, 01:00',
    );
    const days = event({ allDay: true, startDate: '2026-12-31', endDate: '2027-01-02' });
    expect(formatWhen(days, '24h', now)).toBe('Thursday, December 31 – Friday, January 1, 2027');
  });

  it('describes reminders', () => {
    expect(describeReminder({ id: 'a', method: 'email', amount: 1, unit: 'days' })).toBe(
      '1 day before by email',
    );
    expect(describeReminder({ id: 'a', method: 'notification', amount: 0, unit: 'days' })).toBe(
      'At the start',
    );
  });
});

describe('changes to a repeating event', () => {
  const organizer = { email: 'me@example.com', name: 'Me' };
  const before = event({
    recurrence: 'FREQ=DAILY',
    recurringEventId: 'e1',
    organizer,
    attendees: [
      { email: 'me@example.com', name: null, rsvp: 'accepted', permissions: [] },
      { email: 'a@example.com', name: null, rsvp: 'pending', permissions: ['invite'] },
    ],
  } as Partial<CalendarEvent>);
  const guests = [{ email: 'a@example.com', permissions: ['invite'] }];

  it('does not mistake the organizer or the order for a change of guests', () => {
    expect(guestsChanged(before, { ...before, guests } as CalendarEvent)).toBe(false);
    expect(guestsChanged(before, { ...before, guests: [] } as CalendarEvent)).toBe(true);
  });

  it('offers only the occurrences a change can be for', () => {
    expect(scopesFor(before, { ...before, title: 'x' })).toEqual(['this', 'following', 'all']);
    expect(scopesFor(before, { ...before, recurrence: null })).toEqual(['following', 'all']);
    expect(scopesFor(before, { ...before, calendarId: 'c2' })).toEqual(['all']);
  });

  it('leaves the guests out of a change to one occurrence', () => {
    const next = { ...before, guests } as CalendarEvent;
    expect(changeInput(before, next, { scope: 'this' })).not.toHaveProperty('guests');
    expect(changeInput(before, next, { scope: 'all' })).toHaveProperty('guests');
  });
});

describe('browser reminders', () => {
  const base = {
    id: 'e1',
    title: 'Event',
    allDay: false,
    startAt: at(22, 9).toISOString(),
    endAt: at(22, 10).toISOString(),
    notifications: [
      { id: 'n', method: 'notification', amount: 10, unit: 'minutes' },
      { id: 'm', method: 'email', amount: 10, unit: 'minutes' },
    ] as NotificationItem[],
  };

  it('is due from its time until the event starts, once', () => {
    const all = remindersOf([base]);
    expect(all).toHaveLength(1);
    const due = (now: Date, shown = {}) => dueReminders(all, shown, now.getTime()).length;
    expect(due(at(22, 8, 49))).toBe(0);
    expect(due(at(22, 8, 50))).toBe(1);
    expect(due(at(22, 8, 59))).toBe(1);
    expect(due(at(22, 9, 5))).toBe(0);
    expect(due(at(22, 8, 50), { [all[0]!.id]: 1 })).toBe(0);
  });

  it('stays quiet for finished tasks and declined events', () => {
    expect(remindersOf([{ ...base, completedAt: 'x' }])).toEqual([]);
    expect(remindersOf([{ ...base, myRsvp: 'declined' }])).toEqual([]);
  });
});

describe('layoutMonthWeek', () => {
  const days = Array.from({ length: 7 }, (_, i) => new Date(2026, 11, 20 + i));
  const many = Array.from({ length: 5 }, (_, i) =>
    event({
      id: `e${i}`,
      start: at(22, 9 + i).toISOString(),
      end: at(22, 10 + i).toISOString(),
    }),
  );
  it('shows everything that fits and counts the rest', () => {
    expect(layoutMonthWeek(days, many, 5).hidden[2]).toBe(0);
    const tight = layoutMonthWeek(days, many, 3);
    expect(tight.visible).toHaveLength(2);
    expect(tight.hidden).toEqual([0, 0, 3, 0, 0, 0, 0]);
  });
});

describe('hoursError', () => {
  const day = (...r: [string, string][]) => ({ '1': r.map(([start, end]) => ({ start, end })) });
  it('accepts sensible hours and explains the others', () => {
    expect(hoursError(day(['09:00', '12:00'], ['13:00', '17:00']), 30)).toBeNull();
    expect(hoursError({}, 30)).toMatch(/at least one day/);
    expect(hoursError(day(['12:00', '09:00']), 30)).toMatch(/before they start/);
    expect(hoursError(day(['09:00', '12:00'], ['11:00', '13:00']), 30)).toMatch(/overlap/);
    expect(hoursError(day(['09:00', '09:15']), 30)).toMatch(/shorter/);
    expect(hoursError(day(['', '09:15']), 30)).toMatch(/Enter the hours/);
  });
});
