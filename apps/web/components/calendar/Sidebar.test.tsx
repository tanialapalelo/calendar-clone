import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import { Sidebar } from './Sidebar';

const props = {
  currentDate: new Date(2026, 11, 19),
  selectedDate: new Date(2026, 11, 19),
  calendars: [],
  visibleCalendarIds: new Set<string>(),
  onToggleCalendar: vi.fn(),
  onCreateCalendar: vi.fn(async () => {}),
  onUpdateCalendar: vi.fn(async () => {}),
  onDeleteCalendar: vi.fn(async () => {}),
  onPickDate: vi.fn(),
};

describe('Sidebar "New calendar" dialog', () => {
  it('is a labelled modal dialog that Escape closes', async () => {
    render(<Sidebar {...props} />);
    // Two controls add a calendar (the + in the heading and the row below the list).
    await userEvent.setup().click(screen.getAllByRole('button', { name: /add calendar/i })[0]!);

    const dialog = screen.getByRole('dialog', { name: 'New calendar' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
