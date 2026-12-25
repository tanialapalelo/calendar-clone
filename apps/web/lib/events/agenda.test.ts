import { describe, expect, it } from 'vitest';
import { agendaForDay, isPast } from './day';

const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
const ev = (id: string, start: string, end: string, over = {}) =>
  ({ id, title: id, start, end, allDay: false, color: '', ...over }) as CalendarEvent;

describe('agendaForDay', () => {
  const flight = ev('flight', at(27, 20), at(28, 6));
  const standup = (d: number) => ev(`standup${d}`, at(d, 9), at(d, 10));
  const trip = ev('trip', '2026-12-27T00:00:00.000Z', '2026-12-29T00:00:00.000Z', {
    allDay: true,
    startDate: '2026-12-27',
    endDate: '2026-12-29',
  });
  const all = [flight, standup(27), standup(28), trip];
  const ids = (d: number) => agendaForDay(all, new Date(2026, 11, d)).map((e) => e.id);

  it('puts an event that runs past midnight where it starts on each day', () => {
    expect(ids(27)).toEqual(['trip', 'standup27', 'flight']);
    expect(ids(28)).toEqual(['trip', 'flight', 'standup28']);
  });

  it('counts an all-day event as past only after its last day here', () => {
    expect(isPast(trip, new Date(2026, 11, 28, 23, 59))).toBe(false);
    expect(isPast(trip, new Date(2026, 11, 29))).toBe(true);
  });
});
