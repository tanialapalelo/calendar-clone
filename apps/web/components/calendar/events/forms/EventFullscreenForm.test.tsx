import { render, screen, waitFor } from '@testing-library/react';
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
  it('keeps the reminders an event has', () => {
    renderForm({
      event: {
        id: 'e1',
        title: 'Old',
        start: '2026-12-22T09:00:00.000Z',
        end: '2026-12-22T10:00:00.000Z',
        allDay: false,
        notifications: [{ id: 'n1', method: 'email', amount: 45, unit: 'minutes' }],
      } as unknown as CalendarEvent,
    });
    expect((screen.getByLabelText('Reminder type') as HTMLSelectElement).value).toBe('email');
    expect((screen.getByLabelText('Reminder amount') as HTMLInputElement).value).toBe('45');
  });
});

describe('EventFullscreenForm time zone', () => {
  it('does not give an event a zone it did not have', async () => {
    const onSave = vi.fn();
    renderForm({
      onSave,
      event: {
        id: 'e1',
        title: 'Old',
        start: '2026-12-22T09:00:00.000Z',
        end: '2026-12-22T10:00:00.000Z',
        allDay: false,
      } as unknown as CalendarEvent,
    });
    screen.getByRole('button', { name: 'Save' }).click();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]![0].timeZone).toBeUndefined();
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
