import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const replace = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const currentUser = vi.fn();
vi.mock('@/lib/auth/useCurrentUser', () => ({ useCurrentUser: () => currentUser() }));

import { UserMenu } from './UserMenu';

const signedIn = (extra: Record<string, unknown> = {}) =>
  currentUser.mockReturnValue({
    status: 'authenticated',
    user: { sub: 'u1', email: 'real@example.com', name: 'Real Person', ...extra },
  });

describe('UserMenu account deletion', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    replace.mockClear();
    refresh.mockClear();
  });

  async function openDeleteConfirmation() {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /account menu/i }));
    await user.click(screen.getByRole('button', { name: /delete account/i }));
    return user;
  }

  it('does not delete until the word DELETE is typed', async () => {
    signedIn();
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    render(<UserMenu />);
    const user = await openDeleteConfirmation();

    const confirm = screen.getByRole('button', { name: /delete everything/i });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText(/type delete/i), 'delet');
    expect(confirm).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends DELETE /v1/auth/account with the confirmation and returns to sign in', async () => {
    signedIn();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));
    render(<UserMenu />);
    const user = await openDeleteConfirmation();

    await user.type(screen.getByLabelText(/type delete/i), 'DELETE');
    await user.click(screen.getByRole('button', { name: /delete everything/i }));

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/v1/auth/account');
    expect((init as RequestInit).method).toBe('DELETE');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ confirm: 'DELETE' });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login?deleted=1'));
  });

  it('shows an error and stays signed in when deletion fails', async () => {
    signedIn();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ message: 'nope' }), { status: 500 }),
    );
    render(<UserMenu />);
    const user = await openDeleteConfirmation();
    await user.type(screen.getByLabelText(/type delete/i), 'DELETE');
    await user.click(screen.getByRole('button', { name: /delete everything/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not delete/i);
    expect(replace).not.toHaveBeenCalled();
  });

  it('labels a demo account instead of showing a made-up address', async () => {
    signedIn({ isDemo: true, email: 'demo-abc@demo.invalid', name: 'Demo User' });
    render(<UserMenu />);
    await userEvent.setup().click(screen.getByRole('button', { name: /account menu/i }));
    expect(screen.getByText(/demo account/i)).toBeInTheDocument();
    expect(screen.queryByText(/demo\.invalid/)).not.toBeInTheDocument();
  });
});
