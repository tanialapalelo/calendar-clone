import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/calendars/useCalendarsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/calendars/useCalendarsApi')>()),
  useCalendarsApi: () => ({ calendars: [], visibleCalendarIds: new Set<string>(), loaded: true }),
}));

import { EventFullscreenForm } from './EventFullscreenForm';
import { saveEventDraft, peekEventDraft } from '@/lib/events/draft';

const renderForm = (props: Partial<Parameters<typeof EventFullscreenForm>[0]> = {}) =>
  render(
    <EventFullscreenForm
      initialDate={new Date('2026-12-22T15:00:00')}
      onClose={() => {}}
      onCreate={vi.fn(async () => true)}
      {...props}
    />,
  );

describe('EventFullscreenForm reminders', () => {
  it('starts with no reminder, and a new one is an email, the only kind delivered', async () => {
    renderForm();
    expect(screen.queryByLabelText('Reminder type')).toBeNull();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Add notification' }));

    const type = screen.getByLabelText('Reminder type') as HTMLSelectElement;
    expect(type.value).toBe('email');
    // The popup kind is not offered for a new reminder.
    expect(Array.from(type.options).map((o) => o.value)).toEqual(['email']);
    expect(screen.getByLabelText('Reminder amount')).toBeTruthy();
    expect(screen.getByLabelText('Reminder unit')).toBeTruthy();
  });

  it('still shows a popup reminder an event already has, labelled as not delivered', () => {
    renderForm({
      event: {
        id: 'e1',
        title: 'Old',
        start: '2026-12-22T09:00:00.000Z',
        end: '2026-12-22T10:00:00.000Z',
        allDay: false,
        notifications: [{ id: 'n1', method: 'notification', amount: 10, unit: 'minutes' }],
      } as unknown as CalendarEvent,
    });
    const type = screen.getByLabelText('Reminder type') as HTMLSelectElement;
    expect(type.value).toBe('notification');
    expect(type.selectedOptions[0]!.textContent).toBe('Popup (not delivered)');
  });
});

describe('EventFullscreenForm draft', () => {
  it('opens with what was typed in the compact dialog', async () => {
    sessionStorage.clear();
    saveEventDraft({
      title: 'Planning',
      start: '2026-12-22T09:00',
      end: '2026-12-22T10:00',
      allDay: false,
      guests: [],
      location: 'Room 4',
      calendarId: '',
    });
    renderForm({ draft: peekEventDraft() });
    await waitFor(() =>
      expect((screen.getByPlaceholderText('Add title') as HTMLInputElement).value).toBe('Planning'),
    );
    expect((screen.getByPlaceholderText('Add location') as HTMLInputElement).value).toBe('Room 4');
  });
});
