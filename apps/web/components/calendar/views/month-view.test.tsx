import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MonthView } from './MonthView';

const noop = () => {};
const standup = {
  id: 'e1',
  title: 'Standup',
  start: new Date(2026, 11, 22, 9, 0).toISOString(),
  end: new Date(2026, 11, 22, 9, 30).toISOString(),
  allDay: false,
  color: '#0B57D0',
} as CalendarEvent;
const retreat = {
  id: 'e2',
  title: 'Retreat',
  start: '2026-12-23T00:00:00.000Z',
  end: '2026-12-26T00:00:00.000Z',
  startDate: '2026-12-23',
  endDate: '2026-12-26',
  allDay: true,
  color: '#0B57D0',
} as CalendarEvent;

describe('MonthView', () => {
  const view = () => (
    <MonthView
      date={new Date(2026, 11, 22)}
      events={[standup, retreat]}
      onCreateEvent={noop}
      onOpenEvent={noop}
    />
  );

  it('makes events reachable from the keyboard: chips and bars are buttons', () => {
    render(view());
    expect(screen.getByRole('button', { name: /standup/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /retreat/i })).toBeTruthy();
  });

  it('does not nest a button role around the day number button', () => {
    const { container } = render(view());
    // Day cells hold their own buttons; the cell itself must not be one.
    expect(container.querySelectorAll('div[role="button"]')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Tuesday, December 22' })).toBeTruthy();
  });
});
