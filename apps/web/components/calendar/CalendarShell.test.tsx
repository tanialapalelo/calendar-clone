import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// The shell's own behaviour is under test, not its children.
vi.mock('./CalendarHeader', () => ({
  CalendarHeader: (p: { onToggleSidebar: () => void }) => (
    <button onClick={p.onToggleSidebar}>Toggle sidebar</button>
  ),
}));
vi.mock('./Sidebar', () => ({ Sidebar: () => <button>sidebar control</button> }));
vi.mock('./CreateMenu', () => ({ CreateMenu: () => <button>Create</button> }));
vi.mock('./views/DayView', () => ({ DayView: () => null }));
vi.mock('./views/MonthView', () => ({ MonthView: () => null }));
vi.mock('./views/WeekView', () => ({ WeekView: () => null }));
vi.mock('./views/YearView', () => ({ YearView: () => null }));

import { CalendarShell } from './CalendarShell';

const noop = vi.fn();
const props = {
  view: 'month' as const,
  date: new Date(2026, 11, 19),
  events: [],
  calendars: [],
  visibleCalendarIds: new Set<string>(),
  onToggleCalendar: noop,
  onCreateCalendar: vi.fn(async () => {}),
  onUpdateCalendar: vi.fn(async () => {}),
  onDeleteCalendar: vi.fn(async () => {}),
  onChangeView: noop,
  onChangeDate: noop,
  onNavigate: noop,
  onCreateEvent: noop,
  onOpenEvent: noop,
  onPickSearchResult: noop,
  onOpenDayPopover: noop,
};

const asides = (c: HTMLElement) => Array.from(c.querySelectorAll('aside'));
// jsdom has no `inert` property; React sets the attribute.
const inert = (a: Element) => a.hasAttribute('inert');

describe('CalendarShell sidebar', () => {
  it('takes a collapsed sidebar out of the tab order, not just out of sight', () => {
    const { container, getByText } = render(<CalendarShell {...props} />);
    // Open on a desktop-width screen: nothing is inert.
    expect(asides(container).every((a) => !inert(a))).toBe(true);

    fireEvent.click(getByText('Toggle sidebar'));
    expect(asides(container).every((a) => inert(a))).toBe(true);
  });
});

describe('CalendarShell phone drawer', () => {
  it('starts closed and Escape closes it again', () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: q.includes('max-width'),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      const { container, getByText } = render(<CalendarShell {...props} />);
      expect(asides(container).every((a) => inert(a))).toBe(true);

      fireEvent.click(getByText('Toggle sidebar'));
      expect(asides(container).some((a) => !inert(a))).toBe(true);

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(asides(container).every((a) => inert(a))).toBe(true);
    } finally {
      window.matchMedia = original;
    }
  });
});
