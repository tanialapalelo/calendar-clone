import { describe, expect, it, vi } from 'vitest';
import type { ApiEvent } from '@/lib/api/events';
import { collectEventsForExport } from './export';

const api = (over: Partial<ApiEvent>): ApiEvent =>
  ({
    id: 'x',
    calendarId: 'cal1',
    title: 'T',
    description: null,
    location: null,
    allDay: false,
    startAt: '2026-12-22T09:00:00.000Z',
    endAt: '2026-12-22T10:00:00.000Z',
    timeZone: 'UTC',
    color: null,
    recurrenceRule: null,
    recurrenceTimeZone: null,
    guests: null,
    notifications: null,
    visibility: null,
    busyStatus: null,
    recurringEventId: null,
    originalStartAt: null,
    isRecurringInstance: false,
    createdAt: '',
    updatedAt: '',
    ...over,
  }) as ApiEvent;

const instance = (n: number): ApiEvent =>
  api({
    id: `m1@2026-12-${20 + n}T09:00:00.000Z`,
    title: 'Standup',
    startAt: `2026-12-${20 + n}T09:00:00.000Z`,
    endAt: `2026-12-${20 + n}T09:30:00.000Z`,
    recurrenceRule: 'FREQ=DAILY',
    recurringEventId: 'm1',
    originalStartAt: `2026-12-${20 + n}T09:00:00.000Z`,
    isRecurringInstance: true,
  });

const master = api({
  id: 'm1',
  title: 'Standup',
  startAt: '2026-01-05T09:00:00.000Z',
  endAt: '2026-01-05T09:30:00.000Z',
  recurrenceRule: 'FREQ=DAILY',
  recurrenceTimeZone: 'America/New_York',
});

const now = new Date('2026-12-19T00:00:00.000Z');

describe('collectEventsForExport', () => {
  it('writes a repeating series once, from the series itself, not once per occurrence', async () => {
    const list = vi
      .fn()
      .mockResolvedValue([
        instance(1),
        instance(2),
        instance(3),
        api({ id: 's1', title: 'One-off' }),
      ]);
    const get = vi.fn().mockResolvedValue(master);

    const { events, failedSeries } = await collectEventsForExport({
      list,
      get,
      now,
      isVisible: () => true,
    });

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('m1');
    expect(failedSeries).toBe(0);
    expect(events.map((e) => [e.id, e.start])).toEqual([
      ['s1', '2026-12-22T09:00:00.000Z'],
      ['m1', '2026-01-05T09:00:00.000Z'], // the series' real first day
    ]);
    expect(events[1]!.recurrence).toBe('FREQ=DAILY');
    expect(events[1]!.timeZone).toBe('America/New_York');
  });

  it('asks for a wide range, not just the month on screen', async () => {
    const list = vi.fn().mockResolvedValue([]);
    await collectEventsForExport({ list, get: vi.fn(), now, isVisible: () => true });
    const first = list.mock.calls[0]![0] as { from: Date; to: Date };
    const last = list.mock.calls.at(-1)![0] as { from: Date; to: Date };
    expect(first.from.getUTCFullYear()).toBe(2024);
    expect(last.to.getUTCFullYear()).toBe(2028);
  });

  it('leaves out calendars that are hidden', async () => {
    const list = vi
      .fn()
      .mockResolvedValue([api({ id: 'a', calendarId: 'c1' }), api({ id: 'b', calendarId: 'c2' })]);
    const { events } = await collectEventsForExport({
      list,
      get: vi.fn(),
      now,
      isVisible: (e) => e.calendarId === 'c2',
    });
    expect(events.map((e) => e.id)).toEqual(['b']);
  });

  it('counts a series it could not load rather than failing the whole export', async () => {
    const list = vi.fn().mockResolvedValue([instance(1), api({ id: 's1' })]);
    const get = vi.fn().mockRejectedValue(new Error('gone'));
    const { events, failedSeries } = await collectEventsForExport({
      list,
      get,
      now,
      isVisible: () => true,
    });
    expect(events.map((e) => e.id)).toEqual(['s1']);
    expect(failedSeries).toBe(1);
  });

  it('asks for the range in pieces the server accepts, and lists each event once', async () => {
    const DAY = 86_400_000;
    // The API refuses a window longer than 366 days.
    const list = vi.fn(async ({ from, to }: { from: Date; to: Date }) => {
      if ((to.getTime() - from.getTime()) / DAY > 366) throw new Error('Date range too large');
      // This event is long enough to be returned by two neighbouring windows.
      return [api({ id: 'wide', title: 'Sabbatical' }), api({ id: `at-${from.toISOString()}` })];
    });
    const { events } = await collectEventsForExport({
      list,
      get: vi.fn(),
      isVisible: () => true,
      now,
    });

    const windows = list.mock.calls.map(([r]) => r);
    expect(windows.length).toBeGreaterThan(1);
    // Together the windows cover four years, with no gap between neighbours.
    expect(windows[0]!.from.getTime()).toBeLessThanOrEqual(new Date('2024-12-19').getTime());
    expect(windows.at(-1)!.to.getTime()).toBeGreaterThanOrEqual(new Date('2028-12-19').getTime());
    windows.slice(1).forEach((w, i) => {
      expect(w.from.getTime()).toBeLessThanOrEqual(windows[i]!.to.getTime());
    });
    expect(events.filter((e) => e.title === 'Sabbatical')).toHaveLength(1);
  });
});
