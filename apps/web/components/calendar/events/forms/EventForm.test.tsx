import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: (...a: unknown[]) => mockPush(...a) }),
}));

import { EventFormHost as EventForm } from './test-hosts';
import { peekEventDraft } from '@/lib/events/draft';

describe('EventForm', () => {
  it('sends one request however many times Save is clicked while it is in flight', async () => {
    let finish!: (ok: boolean) => void;
    const onCreate = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <EventForm
        slot={{ start: new Date('2026-12-22T15:00:00') }}
        onClose={() => {}}
        onCreate={onCreate}
      />,
    );
    const user = userEvent.setup();

    await user.type(screen.getByPlaceholderText('Add title'), 'Lunch');
    const save = screen.getByRole('button', { name: /^save$/i });
    await user.click(save);
    await user.click(save);
    await user.click(save);

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(save.hasAttribute('disabled')).toBe(true);

    // When the request fails the form is usable again.
    finish(false);
    await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
  });
});

describe('EventForm "More Options"', () => {
  it('carries what was typed over to the full editor', async () => {
    sessionStorage.clear();
    const push = vi.fn();
    mockPush.mockImplementation(push);
    render(
      <EventForm
        slot={{ start: new Date('2026-12-22T15:00:00') }}
        onClose={() => {}}
        onCreate={() => {}}
      />,
    );
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText('Add title'), 'Planning');
    await user.click(screen.getByRole('button', { name: /more options/i }));

    expect(push).toHaveBeenCalledWith('/events/new?date=2026-12-22');
    const draft = peekEventDraft();
    expect(draft?.title).toBe('Planning');
    expect(draft?.start).toBeTruthy();
  });
});
