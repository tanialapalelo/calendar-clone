import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/calendars/useCalendarsApi', () => ({
  useCalendarsApi: () => ({ calendars: [], visibleCalendarIds: new Set(), loaded: true }),
}));

import { EventPopover } from './EventPopover';

const event = {
  id: 'e1',
  title: 'Planning',
  start: '2026-12-22T09:00:00.000Z',
  end: '2026-12-22T10:00:00.000Z',
  allDay: false,
  color: '#0B57D0',
} as CalendarEvent;

const anchor = { left: 100, top: 100, right: 200, bottom: 130, width: 100, height: 30 } as DOMRect;

const view = (onClose = vi.fn(), onDelete = vi.fn()) =>
  render(
    <EventPopover
      open
      anchorRect={anchor}
      event={event}
      onClose={onClose}
      onUpdate={vi.fn()}
      onDelete={onDelete}
    />,
  );

describe('EventPopover', () => {
  it('names its icon buttons, so a screen reader can tell edit, delete and close apart', () => {
    view();
    expect(screen.getByRole('button', { name: 'Edit event' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete event' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('wraps a long unbroken title instead of letting it run out of the card', () => {
    render(
      <EventPopover
        open
        anchorRect={anchor}
        event={{ ...event, title: 'A'.repeat(200) }}
        onClose={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const title = screen.getByText('A'.repeat(200));
    expect(title.className).toContain('break-words');
    expect(title.className).not.toContain('truncate');
  });

  it('Escape cancels the delete confirmation and leaves the popover open', async () => {
    const onClose = vi.fn();
    const onDelete = vi.fn();
    view(onClose, onDelete);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete event' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete event' })).toBeTruthy();
  });

  it('shows where the event is', () => {
    render(
      <EventPopover
        open
        anchorRect={anchor}
        event={{ ...event, location: 'Room 4' }}
        onClose={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText('Room 4')).toBeTruthy();
  });
});
