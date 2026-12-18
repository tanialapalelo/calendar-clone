import { render, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WeekView } from './WeekView';
import { DayView } from './DayView';

// East of UTC, where an all-day event stored at another zone's midnight overlaps
// two local days if it is compared by instants instead of by its dates.
const savedTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Asia/Jakarta';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const ev = (over: Partial<CalendarEvent>): CalendarEvent =>
  ({
    id: over.id ?? 'e',
    title: 'Event',
    start: '',
    end: '',
    allDay: false,
    color: '#0B57D0',
    ...over,
  }) as CalendarEvent;

const noop = () => {};
// Tuesday Dec 29 2026, in the week of Sun Dec 27 to Sat Jan 2.
const date = () => new Date(2026, 11, 29, 12, 0, 0);

describe('WeekView', () => {
  it('puts an all-day event on the days it covers, whatever zone it was saved in', () => {
    // A New York all-day event on Dec 29: midnight there is 12:00 in Jakarta.
    const nyAllDay = ev({
      id: 'ny',
      title: 'NY all day',
      allDay: true,
      startDate: '2026-12-29',
      endDate: '2026-12-30',
      start: '2026-12-29T05:00:00.000Z',
      end: '2026-12-30T05:00:00.000Z',
    });
    render(<WeekView date={date()} events={[nyAllDay]} onOpenEvent={noop} onCreateEvent={noop} />);
    expect(screen.getAllByText('NY all day')).toHaveLength(1);
  });

  it('keeps an evening event that ends at midnight in the time grid, not the all-day row', () => {
    const dinner = ev({
      id: 'dinner',
      title: 'Dinner',
      start: new Date(2026, 11, 29, 20, 0).toISOString(),
      end: new Date(2026, 11, 30, 0, 0).toISOString(),
    });
    render(<WeekView date={date()} events={[dinner]} onOpenEvent={noop} onCreateEvent={noop} />);
    expect(screen.queryByText('all-day')).toBeNull();
    expect(screen.getAllByText('Dinner')).toHaveLength(1);
  });

  it('shows an event that runs past midnight on each day it touches, in the grid', () => {
    const late = ev({
      id: 'late',
      title: 'Late',
      start: new Date(2026, 11, 29, 22, 0).toISOString(),
      end: new Date(2026, 11, 30, 2, 0).toISOString(),
    });
    render(<WeekView date={date()} events={[late]} onOpenEvent={noop} onCreateEvent={noop} />);
    expect(screen.queryByText('all-day')).toBeNull();
    expect(screen.getAllByText('Late')).toHaveLength(2);
  });
});

describe('DayView', () => {
  it('lists an all-day event in its own row, not as a block that takes a column from timed events', () => {
    const allDay = ev({
      id: 'a',
      title: 'Holiday',
      allDay: true,
      startDate: '2026-12-29',
      endDate: '2026-12-30',
      start: '2026-12-29T00:00:00.000Z',
      end: '2026-12-30T00:00:00.000Z',
    });
    const meeting = ev({
      id: 'm',
      title: 'Meeting',
      start: new Date(2026, 11, 29, 9, 0).toISOString(),
      end: new Date(2026, 11, 29, 10, 0).toISOString(),
    });
    render(<DayView date={date()} events={[allDay, meeting]} onOpenEvent={noop} />);

    const row = screen.getByTestId('day-all-day-row');
    expect(within(row).getByText('Holiday')).toBeTruthy();
    // The meeting keeps the full width: nothing else shares its column.
    const block = screen.getByText('Meeting').closest('button')!;
    expect(block.style.width).toContain('100%');
  });

  it('shows an event that runs past midnight at its real time on each day', () => {
    const late = ev({
      id: 'late',
      title: 'Late',
      start: new Date(2026, 11, 29, 22, 0).toISOString(),
      end: new Date(2026, 11, 30, 2, 0).toISOString(),
    });
    render(<DayView date={date()} events={[late]} onOpenEvent={noop} />);
    const block = screen.getByText('Late').closest('button')!;
    // 22:00 is 22 * 48px from the top of the grid, not 0.
    expect(block.style.top).not.toBe('0px');
    expect(parseFloat(block.style.top)).toBeGreaterThan(0);
  });
});
