import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const replace = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh }) }));

import { DemoButton } from './DemoButton';

describe('DemoButton', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    replace.mockClear();
    refresh.mockClear();
  });

  it('starts the demo with a POST, never a link, then opens the calendar', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    render(<DemoButton />);

    await userEvent.setup().click(screen.getByRole('button', { name: /try demo account/i }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/v1/auth/demo');
    expect((init as RequestInit).method).toBe('POST');
    expect((init as RequestInit).credentials).toBe('include');
    // The sample events are laid out in the visitor's own time zone.
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  });

  it('tells the visitor when the demo is busy', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ message: 'busy' }), { status: 429 }),
    );
    render(<DemoButton />);

    await userEvent.setup().click(screen.getByRole('button', { name: /try demo account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/busy/i);
    expect(replace).not.toHaveBeenCalled();
  });
});
