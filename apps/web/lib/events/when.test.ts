import { describe, expect, it } from 'vitest';
import {
  toInstant,
  type When,
  whenError,
  whenFields,
  whenFromEvent,
  whenFromSlot,
  withAllDay,
  withStart,
} from './when';

const when = (over: Partial<When> = {}): When => ({
  start: '2026-12-22T09:00',
  end: '2026-12-22T10:00',
  allDay: false,
  timeZone: 'Asia/Jakarta',
  ...over,
});

describe('when', () => {
  it('reads the fields on the clock of the chosen zone', () => {
    expect(whenFields(when()).start).toBe('2026-12-22T02:00:00.000Z');
    expect(whenFields(when({ timeZone: 'America/New_York' })).start).toBe(
      '2026-12-22T14:00:00.000Z',
    );
  });

  it('shows a saved event in a zone and saves the same instants back', () => {
    const ev = {
      start: '2026-12-22T14:00:00.000Z',
      end: '2026-12-23T01:30:00.000Z',
      allDay: false,
    } as CalendarEvent;
    const w = whenFromEvent(ev, 'America/New_York');
    expect(w).toMatchObject({ start: '2026-12-22T09:00', end: '2026-12-22T20:30' });
    expect(whenFields(w)).toMatchObject({ start: ev.start, end: ev.end });
  });

  it('keeps an all-day event on its own dates, with an exclusive end', () => {
    const ev = {
      start: '2026-12-24T00:00:00.000Z',
      end: '2026-12-27T00:00:00.000Z',
      startDate: '2026-12-24',
      endDate: '2026-12-27',
      allDay: true,
    } as CalendarEvent;
    const w = whenFromEvent(ev, 'UTC');
    expect(w.end.slice(0, 10)).toBe('2026-12-26');
    expect(whenFields(w)).toMatchObject({ startDate: '2026-12-24', endDate: '2026-12-27' });
  });

  it('keeps the length when the start moves, also over midnight', () => {
    expect(withStart(when(), '2026-12-22T23:30')).toMatchObject({ end: '2026-12-23T00:30' });
    // A half-typed date leaves the end alone.
    expect(withStart(when(), 'T10:00').end).toBe('2026-12-22T10:00');
  });

  it('says what is wrong', () => {
    expect(whenError(when())).toBeNull();
    expect(whenError(when({ end: '2026-12-22T09:00' }))).toMatch(/after start/);
    expect(whenError(when({ start: '' }))).toMatch(/start and an end/);
    expect(whenError(when({ allDay: true, end: '2026-12-21T00:00' }))).toMatch(/last day/);
    expect(whenError(when({ allDay: true, end: '2026-12-22T00:00' }))).toBeNull();
  });

  it('gives an event that never had a time the morning', () => {
    const w = withAllDay(when({ allDay: true, start: '2026-12-22T00:00' }), false, 60);
    expect(w).toMatchObject({ start: '2026-12-22T09:00', end: '2026-12-22T10:00', allDay: false });
  });

  it('uses the picked range, or the default length without one', () => {
    const start = new Date(2026, 11, 22, 9, 0);
    expect(whenFromSlot({ start }, 45).end).toBe('2026-12-22T09:45');
    expect(whenFromSlot({ start, end: new Date(2026, 11, 22, 12, 0) }, 45).end).toBe(
      '2026-12-22T12:00',
    );
  });

  it('is invalid, not a crash, for half-typed input', () => {
    expect(Number.isNaN(toInstant('2026-12-', 'UTC').getTime())).toBe(true);
  });
});
