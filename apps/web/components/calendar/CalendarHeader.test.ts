import { describe, expect, it } from 'vitest';
import { formatSearchResultWhen } from './CalendarHeader';

describe('formatSearchResultWhen', () => {
  it('says "All day" for an all-day event, from its own date', () => {
    const ev = {
      allDay: true,
      start: '2026-12-23T17:00:00.000Z', // midnight Dec 24 in Jakarta, as stored
      startDate: '2026-12-24',
    } as CalendarEvent;
    expect(formatSearchResultWhen(ev)).toBe('Dec 24, 2026 · All day');
  });

  it('shows the local time of day for a timed event', () => {
    const ev = {
      allDay: false,
      start: new Date(2026, 11, 22, 9, 30).toISOString(),
    } as CalendarEvent;
    expect(formatSearchResultWhen(ev)).toBe('Dec 22, 2026 · 09:30');
  });
});
