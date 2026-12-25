'use client';

import { addDays, format, isSameDay } from 'date-fns';
import { useEffect, useMemo, useState } from 'react';
import { inputClass } from '@/components/calendar/events/fields/WhenFields';
import { primaryButton, quietButton } from '@/components/ui/Dialog';
import { ApiError, apiFetch } from '@/lib/api/client';
import { browserZone } from '@/lib/events/when';
import { formatTime } from '@/lib/settings/useSettings';

type Details = {
  title: string;
  description: string | null;
  location: string | null;
  durationMin: number;
  maxDaysAhead: number;
  timeZone: string;
  host: string | null;
};

const WINDOW_DAYS = 28;

function prefers24h(): boolean {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 === false;
}

/** The public page where a visitor picks a free time. No account needed. */
export function BookClient({ slug }: { slug: string }) {
  const base = `/v1/booking/${encodeURIComponent(slug)}`;
  const [details, setDetails] = useState<Details | 'missing' | 'failed' | null>(null);
  const [first] = useState(() => new Date());
  const [page, setPage] = useState(0);
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<{ query: string; slots: Date[] | null } | null>(null);
  const [day, setDay] = useState<Date | null>(null);
  const [slot, setSlot] = useState<Date | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<Date | null>(null);
  const clock = useMemo(() => (prefers24h() ? '24h' : '12h'), []);

  useEffect(() => {
    let current = true;
    apiFetch<Details>(base)
      .then((d) => current && setDetails(d))
      .catch(
        (err: unknown) =>
          current &&
          setDetails(err instanceof ApiError && err.status === 404 ? 'missing' : 'failed'),
      );
    return () => {
      current = false;
    };
  }, [base]);

  const query = `${page}/${round}`;
  useEffect(() => {
    let current = true;
    const from = addDays(first, page * WINDOW_DAYS);
    const params = new URLSearchParams({
      from: from.toISOString(),
      to: addDays(from, WINDOW_DAYS).toISOString(),
    });
    apiFetch<string[]>(`${base}/slots?${params.toString()}`)
      .then((list) => current && setAnswer({ query, slots: list.map((s) => new Date(s)) }))
      .catch(() => current && setAnswer({ query, slots: null }));
    return () => {
      current = false;
    };
  }, [base, first, page, query]);

  const slots = answer?.query === query ? answer.slots : undefined;
  const days = useMemo(() => {
    const out: Date[] = [];
    for (const s of slots ?? []) if (!out.some((d) => isSameDay(d, s))) out.push(s);
    return out;
  }, [slots]);
  const shownDay = days.find((d) => day && isSameDay(d, day)) ?? days[0];

  const frame = (children: React.ReactNode) => (
    <main className="flex min-h-dvh items-start justify-center bg-[var(--bg-app)] px-3 py-6 text-[var(--gcal-text)] sm:items-center">
      <div className="w-full max-w-xl rounded-2xl border border-[var(--gcal-border)] bg-[var(--bg-surface)] p-5 sm:p-8">
        {children}
      </div>
    </main>
  );

  if (!details) return frame(<p role="status">Loading…</p>);
  if (details === 'missing')
    return frame(
      <p>This booking page does not exist, or it is not taking bookings at the moment.</p>,
    );
  if (details === 'failed')
    return frame(<p role="alert">The page could not be loaded. Please try again in a moment.</p>);

  const timeRange = (start: Date) =>
    `${format(start, 'EEEE, MMMM d')}, ${formatTime(start, clock)} – ${formatTime(
      new Date(start.getTime() + details.durationMin * 60_000),
      clock,
    )}`;

  if (booked)
    return frame(
      <div role="status">
        <h1 className="text-2xl">You are booked</h1>
        <p className="mt-3 font-medium">{details.title}</p>
        <p>{timeRange(booked)}</p>
        {details.location && <p className="break-words">{details.location}</p>}
        <p className="mt-4 text-sm text-[var(--gcal-text-muted)]">
          An invitation is on its way to {email}. Use it to change your answer or cancel.
        </p>
      </div>,
    );

  const book = async () => {
    if (!slot || sending) return;
    setSending(true);
    setError(null);
    try {
      await apiFetch(base, {
        method: 'POST',
        body: JSON.stringify({
          start: slot.toISOString(),
          name: name.trim(),
          email: email.trim(),
          note: note.trim() || undefined,
        }),
      });
      setBooked(slot);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 409) {
        setSlot(null);
        setRound((r) => r + 1);
        setError('Someone just took that time. Please pick another one.');
      } else if (status === 429) setError('Too many attempts. Please try again later.');
      else if (status === 400) setError('Check your name and email address.');
      else setError('The booking did not go through. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const isLast = (page + 1) * WINDOW_DAYS >= details.maxDaysAhead;

  return frame(
    <>
      {details.host && <p className="text-sm text-[var(--gcal-text-muted)]">{details.host}</p>}
      <h1 className="text-2xl break-words">{details.title}</h1>
      <p className="mt-1 text-sm text-[var(--gcal-text-muted)]">
        {details.durationMin} minutes
        {details.location ? `, ${details.location}` : ''}
      </p>
      {details.description && (
        <p className="mt-3 text-sm break-words whitespace-pre-line">{details.description}</p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {slot ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void book();
          }}
        >
          <p className="font-medium">{timeRange(slot)}</p>
          <label className="block text-sm">
            Your name
            <input
              required
              autoFocus
              autoComplete="name"
              maxLength={100}
              className={`${inputClass} mt-1 w-full`}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            Email address
            <input
              required
              type="email"
              autoComplete="email"
              maxLength={254}
              className={`${inputClass} mt-1 w-full`}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            Anything to know beforehand (optional)
            <textarea
              rows={3}
              maxLength={1000}
              className={`${inputClass} mt-1 w-full`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <p className="text-xs text-[var(--gcal-text-muted)]">
            Your name, email address and note go to the person you book with. See the{' '}
            <a href="/privacy" className="underline">
              privacy notice
            </a>
            .
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className={quietButton} onClick={() => setSlot(null)}>
              Back
            </button>
            <button type="submit" className={primaryButton} disabled={sending}>
              Book
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-6">
          {slots === undefined && <p role="status">Looking for free times…</p>}
          {slots === null && (
            <p role="alert">
              The free times could not be loaded.{' '}
              <button type="button" className="underline" onClick={() => setRound((r) => r + 1)}>
                Try again
              </button>
            </p>
          )}
          {slots?.length === 0 && <p>No free times in these four weeks.</p>}
          {shownDay && (
            <>
              <h2 className="mb-2 text-sm font-medium">Pick a day</h2>
              <div className="flex flex-wrap gap-2">
                {days.map((d) => (
                  <button
                    key={d.getTime()}
                    type="button"
                    aria-pressed={d === shownDay}
                    onClick={() => setDay(d)}
                    className={`rounded-lg border px-3 py-2 text-sm ${
                      d === shownDay
                        ? 'border-[#0B57D0] bg-[#0B57D0] text-white'
                        : 'border-[var(--gcal-border)] hover:bg-[var(--gcal-bg-hover)]'
                    }`}
                  >
                    {format(d, 'EEE, MMM d')}
                  </button>
                ))}
              </div>
              <h2 className="mt-5 mb-2 text-sm font-medium">
                Times on {format(shownDay, 'EEEE, MMMM d')}
              </h2>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {slots!
                  .filter((s) => isSameDay(s, shownDay))
                  .map((s) => (
                    <button
                      key={s.getTime()}
                      type="button"
                      onClick={() => {
                        setSlot(s);
                        setError(null);
                      }}
                      className="rounded-lg border border-[var(--gcal-border)] py-2 text-sm font-medium text-[#0B57D0] hover:bg-[var(--gcal-bg-hover)] dark:text-blue-300"
                    >
                      {formatTime(s, clock)}
                    </button>
                  ))}
              </div>
            </>
          )}
          <div className="mt-5 -ml-4 flex">
            {page > 0 && (
              <button type="button" className={quietButton} onClick={() => setPage(page - 1)}>
                Earlier dates
              </button>
            )}
            {!isLast && (
              <button type="button" className={quietButton} onClick={() => setPage(page + 1)}>
                Later dates
              </button>
            )}
          </div>
          <p className="mt-3 text-xs text-[var(--gcal-text-muted)]">
            Times are shown in your time zone, {browserZone().replace(/_/g, ' ')}.
          </p>
        </div>
      )}
    </>,
  );
}
