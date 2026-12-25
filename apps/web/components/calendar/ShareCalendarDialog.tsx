'use client';

import { XIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { inputClass } from '@/components/calendar/events/fields/WhenFields';
import { Dialog, primaryButton, quietButton } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { ApiError, apiFetch } from '@/lib/api/client';
import { type ApiCalendar, isOwn } from '@/lib/calendars/useCalendarsApi';

type Role = 'freeBusy' | 'reader' | 'writer' | 'manager';
type Share = { id: string; email: string; role: Role; accepted: boolean };

const ROLES: [Role, string][] = [
  ['freeBusy', 'See only free/busy'],
  ['reader', 'See all event details'],
  ['writer', 'Make changes to events'],
  ['manager', 'Make changes and manage sharing'],
];

const reason = (err: unknown, fallback: string) =>
  err instanceof ApiError && err.status < 500 && err.message ? String(err.message) : fallback;

function RoleSelect(props: { label: string; value: Role; onChange: (r: Role) => void }) {
  return (
    <select
      aria-label={props.label}
      className={`${inputClass} min-w-0 flex-1`}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value as Role)}
    >
      {ROLES.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

/** The secret address other calendar apps can subscribe to. */
function FeedAddress({ base }: { base: string }) {
  const { showToast } = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    apiFetch<{ url: string | null }>(`${base}/feed`)
      .then((r) => current && setUrl(r.url))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [base]);

  const change = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    try {
      const r = await apiFetch<{ url: string } | undefined>(`${base}/feed`, { method });
      setUrl(r?.url ?? null);
    } catch (err) {
      showToast(reason(err, 'The address could not be changed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-6">
      <h3 className="text-sm font-medium">Secret address in iCal format</h3>
      <p className="mt-1 text-sm text-[var(--gcal-text-muted)]">
        Other calendar apps can show this calendar with it. Anyone who has the address sees every
        event, so share it with care.
      </p>
      {url && (
        <input
          readOnly
          aria-label="Secret address"
          className={`${inputClass} mt-2 w-full`}
          value={url}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      <div className="mt-1 -ml-4 flex flex-wrap">
        {url && (
          <button
            type="button"
            className={quietButton}
            onClick={() =>
              void navigator.clipboard.writeText(url).then(
                () => showToast('Address copied', 'success'),
                () => showToast('Select the address and copy it', 'info'),
              )
            }
          >
            Copy
          </button>
        )}
        <button
          type="button"
          className={quietButton}
          disabled={busy}
          onClick={() => void change('POST')}
        >
          {url ? 'Replace' : 'Create address'}
        </button>
        {url && (
          <button
            type="button"
            className={quietButton}
            disabled={busy}
            onClick={() => void change('DELETE')}
          >
            Turn off
          </button>
        )}
      </div>
    </section>
  );
}

export function ShareCalendarDialog(props: { calendar: ApiCalendar; onClose: () => void }) {
  const { calendar, onClose } = props;
  const { showToast } = useToast();
  const [shares, setShares] = useState<Share[] | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('reader');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/v1/calendars/${encodeURIComponent(calendar.id)}`;

  useEffect(() => {
    let current = true;
    apiFetch<Share[]>(`${base}/shares`)
      .then((s) => current && setShares(s))
      .catch(() => current && setError('The list of people could not be loaded.'));
    return () => {
      current = false;
    };
  }, [base]);

  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await change();
      setShares(await apiFetch<Share[]>(`${base}/shares`));
      return true;
    } catch (err) {
      setError(reason(err, 'That did not work. Please try again.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const added = await run(() =>
      apiFetch(`${base}/shares`, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim().toLowerCase(), role }),
      }),
    );
    if (!added) return;
    showToast(`${email.trim()} can now add this calendar`, 'success');
    setEmail('');
  };

  return (
    <Dialog title={`Share “${calendar.name}”`} onClose={onClose} wide>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input
          type="email"
          required
          autoFocus
          aria-label="Email address"
          placeholder="Add someone by email"
          className={`${inputClass} w-full`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <div className="flex gap-2">
          <RoleSelect label="Permission" value={role} onChange={setRole} />
          <button type="submit" className={primaryButton} disabled={busy || !email.trim()}>
            Share
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <ul className="mt-4 divide-y divide-[var(--gcal-border)]">
        {shares?.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2.5">
            <span className="min-w-0 basis-full text-sm sm:flex-1 sm:basis-auto">
              <span className="block truncate">{s.email}</span>
              {!s.accepted && (
                <span className="block text-xs text-[var(--gcal-text-muted)]">
                  Has not added it yet
                </span>
              )}
            </span>
            <RoleSelect
              label={`Permission of ${s.email}`}
              value={s.role}
              onChange={(r) =>
                void run(() =>
                  apiFetch(`${base}/shares/${encodeURIComponent(s.id)}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ role: r }),
                  }),
                )
              }
            />
            <button
              type="button"
              aria-label={`Stop sharing with ${s.email}`}
              disabled={busy}
              onClick={() =>
                void run(() =>
                  apiFetch(`${base}/shares/${encodeURIComponent(s.id)}`, { method: 'DELETE' }),
                )
              }
              className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
            >
              <XIcon size={16} aria-hidden="true" />
            </button>
          </li>
        ))}
        {shares?.length === 0 && (
          <li className="py-2 text-sm text-[var(--gcal-text-muted)]">
            Only you can see this calendar.
          </li>
        )}
      </ul>
      {isOwn(calendar) && <FeedAddress base={base} />}
    </Dialog>
  );
}
