'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LogOutIcon, Trash2Icon, UserIcon } from 'lucide-react';
import { useCurrentUser } from '@/lib/auth/useCurrentUser';
import { API_URL, apiFetch } from '@/lib/api/client';
import { resetCalendars } from '@/lib/calendars/useCalendarsApi';
import { resetSettings } from '@/lib/settings/useSettings';

/** Nothing of this person stays in the browser for the next one. */
function forget() {
  resetCalendars();
  resetSettings();
  localStorage.removeItem('calclone:hidden-calendars');
  localStorage.removeItem('calclone:shown-reminders');
}

export function UserMenu() {
  const state = useCurrentUser();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setConfirming(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (state.status === 'loading') {
    return <div className="h-8 w-8 animate-pulse rounded-full bg-gray-200" />;
  }

  if (state.status === 'unauthenticated') {
    return (
      <Link
        href="/login"
        className="rounded-full bg-[#0B57D0] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#044dc2] sm:text-sm"
      >
        Sign in
      </Link>
    );
  }

  const { user } = state;
  const initials = user.name
    ? user.name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    : (user.email[0]?.toUpperCase() ?? '?');

  async function signOut() {
    await fetch(`${API_URL}/v1/auth/logout`, { method: 'POST', credentials: 'include' });
    forget();
    router.replace('/login');
    router.refresh();
  }

  async function deleteAccount() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiFetch('/v1/auth/account', {
        method: 'DELETE',
        body: JSON.stringify({ confirm: 'DELETE' }),
      });
      forget();
      router.replace('/login?deleted=1');
      router.refresh();
    } catch {
      setDeleting(false);
      setDeleteError('Could not delete the account. Please try again.');
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0B57D0] text-xs font-semibold text-white hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B57D0] focus-visible:ring-offset-2"
        onClick={() => setOpen((v) => !v)}
        aria-label="Account menu"
        aria-expanded={open}
        title={user.name ?? user.email}
      >
        <span>{initials}</span>
      </button>

      {open && (
        <div className="absolute top-10 right-0 z-50 w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-gray-200 bg-white py-2 shadow-xl sm:w-72 dark:border-gray-700 dark:bg-gray-800">
          {/* User info */}
          <div className="flex items-center gap-3 px-4 py-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0B57D0] text-sm font-semibold text-white">
              <UserIcon size={18} />
            </div>
            <div className="min-w-0">
              {user.name && <p className="truncate text-sm font-semibold">{user.name}</p>}
              {user.isDemo ? (
                <p className="text-xs">Demo account: deleted nightly, sends no email</p>
              ) : (
                <p className="truncate text-xs">{user.email}</p>
              )}
            </div>
          </div>

          <div className="my-1 border-t border-gray-100 dark:border-gray-700" />

          <button
            type="button"
            className="flex w-full items-center gap-2 px-4 py-2 text-sm"
            onClick={() => void signOut()}
          >
            <LogOutIcon size={15} className="text-gray-400" />
            Sign out
          </button>

          <Link href="/privacy" className="flex w-full items-center gap-2 px-4 py-2 text-sm">
            <span className="w-[15px]" />
            Privacy
          </Link>

          <div className="my-1 border-t border-gray-100 dark:border-gray-700" />

          {!confirming ? (
            <button
              type="button"
              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600"
              onClick={() => setConfirming(true)}
            >
              <Trash2Icon size={15} />
              Delete account
            </button>
          ) : (
            <div className="px-4 py-2 text-sm" role="group" aria-label="Confirm account deletion">
              <p className="mb-2 text-xs">
                This permanently deletes your calendars, events and sign-in. It cannot be undone.
                Type <strong>DELETE</strong> to confirm.
              </p>
              <input
                type="text"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-label="Type DELETE to confirm"
                autoComplete="off"
                className="mb-2 w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900"
              />
              {deleteError && (
                <p role="alert" className="mb-2 text-xs text-red-600">
                  {deleteError}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={typed !== 'DELETE' || deleting}
                  onClick={() => void deleteAccount()}
                  className="rounded-full bg-red-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
                >
                  {deleting ? 'Deleting…' : 'Delete everything'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirming(false);
                    setTyped('');
                  }}
                  className="rounded-full border border-gray-300 px-3 py-1 text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
