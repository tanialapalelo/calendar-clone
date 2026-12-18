import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { EventForm } from './EventForm';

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
        initialDate={new Date('2026-12-22T15:00:00')}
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
