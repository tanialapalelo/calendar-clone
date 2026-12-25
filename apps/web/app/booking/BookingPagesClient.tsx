'use client';

import { XIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { CalendarSelect } from '@/components/calendar/events/fields/CalendarSelect';
import { inputClass, TimeZoneSelect } from '@/components/calendar/events/fields/WhenFields';
import { Dialog, primaryButton, quietButton } from '@/components/ui/Dialog';
import { PageFrame } from '@/components/ui/PageFrame';
import { useToast } from '@/components/ui/Toast';
import { ApiError, apiFetch } from '@/lib/api/client';
import { useCurrentUser } from '@/lib/auth/useCurrentUser';
import { browserZone } from '@/lib/events/when';
import {
  type Availability,
  type BookingPage,
  DEFAULT_AVAILABILITY,
  hoursError,
  WEEKDAYS,
} from '@/lib/booking';

const LENGTHS = [15, 30, 45, 60, 90, 120];
const NOTICE: [number, string][] = [
  [0, 'None'],
  [60, '1 hour'],
  [240, '4 hours'],
  [1440, '1 day'],
  [2880, '2 days'],
  [10080, '1 week'],
];
const withCurrent = (options: [number, string][], value: number): [number, string][] =>
  options.some(([v]) => v === value) ? options : [...options, [value, `${value} minutes`]];

function HoursEditor(props: { value: Availability; onChange: (v: Availability) => void }) {
  const { value, onChange } = props;
  const setDay = (day: number, ranges: { start: string; end: string }[]) => {
    const next = { ...value };
    if (ranges.length > 0) next[day] = ranges;
    else delete next[day];
    onChange(next);
  };
  return (
    <ul className="space-y-2">
      {WEEKDAYS.map(({ day, name }) => {
        const ranges = value[day] ?? [];
        return (
          <li key={day} className="flex items-start gap-3 text-sm">
            <span className="w-24 pt-2">{name}</span>
            <div className="min-w-0 flex-1 space-y-1">
              {ranges.length === 0 && (
                <p className="py-2 text-[var(--gcal-text-muted)]">Unavailable</p>
              )}
              {ranges.map((r, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <input
                    type="time"
                    aria-label={`${name} from`}
                    className={`${inputClass} min-w-0`}
                    value={r.start}
                    onChange={(e) =>
                      setDay(
                        day,
                        ranges.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)),
                      )
                    }
                  />
                  <span>to</span>
                  <input
                    type="time"
                    aria-label={`${name} until`}
                    className={`${inputClass} min-w-0`}
                    value={r.end}
                    onChange={(e) =>
                      setDay(
                        day,
                        ranges.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)),
                      )
                    }
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${name} ${r.start}`}
                    onClick={() =>
                      setDay(
                        day,
                        ranges.filter((_, j) => j !== i),
                      )
                    }
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
                  >
                    <XIcon size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              aria-label={`Add hours on ${name}`}
              className="py-2 font-medium text-[#0B57D0] hover:underline dark:text-blue-300"
              onClick={() =>
                setDay(day, [
                  ...ranges,
                  ranges.length === 0
                    ? { start: '09:00', end: '17:00' }
                    : { start: ranges.at(-1)!.end, end: '20:00' },
                ])
              }
            >
              Add
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PageDialog(props: { page: BookingPage | null; onClose: () => void; onSaved: () => void }) {
  const { page, onClose, onSaved } = props;
  const [title, setTitle] = useState(page?.title ?? '');
  const [description, setDescription] = useState(page?.description ?? '');
  const [location, setLocation] = useState(page?.location ?? '');
  const [durationMin, setDuration] = useState(page?.durationMin ?? 30);
  const [bufferMin, setBuffer] = useState(page?.bufferMin ?? 0);
  const [minNoticeMin, setNotice] = useState(page?.minNoticeMin ?? 240);
  const [maxDaysAhead, setAhead] = useState(page?.maxDaysAhead ?? 60);
  const [timeZone, setTimeZone] = useState(page?.timeZone ?? browserZone());
  const [availability, setAvailability] = useState<Availability>(
    page?.availability ?? DEFAULT_AVAILABILITY,
  );
  const [calendarId, setCalendarId] = useState(page?.calendarId ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const problem = title.trim() ? hoursError(availability, durationMin) : 'Enter a title';
    setError(problem);
    if (problem || saving) return;
    setSaving(true);
    try {
      await apiFetch(
        page ? `/v1/booking-pages/${encodeURIComponent(page.id)}` : '/v1/booking-pages',
        {
          method: page ? 'PATCH' : 'POST',
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            location: location.trim(),
            durationMin,
            bufferMin,
            minNoticeMin,
            maxDaysAhead,
            timeZone,
            availability,
            calendarId: calendarId || undefined,
          }),
        },
      );
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 400
          ? String(err.message)
          : 'It could not be saved. Please try again.',
      );
      setSaving(false);
    }
  };

  const field = 'flex flex-wrap items-center gap-x-3 gap-y-1 text-sm';
  const label = 'w-36';
  const minutes = (n: number): [number, string] => [n, n === 0 ? 'None' : `${n} minutes`];
  const select = (
    name: string,
    value: number,
    options: [number, string][],
    onChange: (n: number) => void,
  ) => (
    <label className={field}>
      <span className={label}>{name}</span>
      <select
        className={inputClass}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {withCurrent(options, value).map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Dialog
      title={page ? 'Edit appointment schedule' : 'New appointment schedule'}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className={quietButton} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButton}
            disabled={saving}
            onClick={() => void save()}
          >
            Save
          </button>
        </>
      }
    >
      <div className="space-y-4 pt-1">
        <input
          autoFocus
          aria-label="Title"
          placeholder="Title, such as Office hours"
          maxLength={200}
          className={`${inputClass} w-full`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        {select('Appointment length', durationMin, LENGTHS.map(minutes), setDuration)}
        {select('Break between', bufferMin, [0, 5, 10, 15, 30, 60].map(minutes), setBuffer)}
        {select('Shortest notice', minNoticeMin, NOTICE, setNotice)}
        <label className={field}>
          <span className={label}>Bookable ahead</span>
          <input
            type="number"
            min={1}
            max={365}
            className={`${inputClass} w-20`}
            value={maxDaysAhead}
            onChange={(e) =>
              setAhead(Math.min(365, Math.max(1, Math.floor(Number(e.target.value)) || 1)))
            }
          />
          <span>days</span>
        </label>
        <div>
          <h3 className="mb-2 text-sm font-medium">Weekly hours</h3>
          <HoursEditor value={availability} onChange={setAvailability} />
        </div>
        <div className={field}>
          <span className={label}>Time zone</span>
          <TimeZoneSelect label="Time zone" value={timeZone} onChange={setTimeZone} />
        </div>
        <div className={field}>
          <span className={label}>Bookings go to</span>
          <CalendarSelect value={calendarId} onChange={setCalendarId} ownOnly />
        </div>
        <input
          aria-label="Location"
          placeholder="Location or meeting link (optional)"
          maxLength={500}
          className={`${inputClass} w-full`}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
        />
        <textarea
          aria-label="Description"
          placeholder="Description (optional)"
          rows={3}
          maxLength={2000}
          className={`${inputClass} w-full`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

export function BookingPagesClient() {
  const { showToast } = useToast();
  const me = useCurrentUser();
  const isDemo = me.status === 'authenticated' && !!me.user.isDemo;
  const [pages, setPages] = useState<BookingPage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<BookingPage | 'new' | null>(null);
  const [deleting, setDeleting] = useState<BookingPage | null>(null);

  const load = useCallback(
    () =>
      apiFetch<BookingPage[]>('/v1/booking-pages')
        .then((list) => {
          setPages(list);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const change = async (page: BookingPage, init: RequestInit, done: string) => {
    try {
      await apiFetch(`/v1/booking-pages/${encodeURIComponent(page.id)}`, init);
      showToast(done, 'success');
    } catch {
      showToast('That did not work. Please try again.', 'error');
    }
    await load();
  };

  const copy = (page: BookingPage) => {
    const url = `${window.location.origin}/book/${page.slug}`;
    navigator.clipboard.writeText(url).then(
      () => showToast('Link copied', 'success'),
      () => showToast(url, 'info'),
    );
  };

  return (
    <PageFrame
      title="Appointment schedules"
      action={
        <button type="button" className={primaryButton} onClick={() => setEditing('new')}>
          New
        </button>
      }
    >
      <p className="text-sm text-[var(--gcal-text-muted)]">
        Share a page where people pick a free time with you. Times you are busy are left out, and
        each booking lands in your calendar.
      </p>
      {isDemo && (
        <p className="mt-3 text-sm">
          In the demo the booking pages are not open to visitors. Sign in with Google to share one.
        </p>
      )}
      {failed && (
        <p role="alert" className="mt-6 text-sm text-red-600 dark:text-red-400">
          Your schedules could not be loaded.{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      )}
      {pages?.length === 0 && <p className="mt-10 text-center">No appointment schedules yet</p>}
      <ul className="mt-4 divide-y divide-[var(--gcal-border)]">
        {pages?.map((p) => (
          <li key={p.id} className="py-4">
            <p className="truncate font-medium">{p.title}</p>
            <p className="text-sm text-[var(--gcal-text-muted)]">
              {p.durationMin} minutes{p.active ? '' : ', not taking bookings'}
            </p>
            <div className="mt-1 -ml-4 flex flex-wrap">
              {p.active && !isDemo && (
                <>
                  <button type="button" className={quietButton} onClick={() => copy(p)}>
                    Copy link
                  </button>
                  <a
                    href={`/book/${p.slug}`}
                    target="_blank"
                    rel="noopener"
                    className={quietButton}
                  >
                    Open page
                  </a>
                </>
              )}
              <button type="button" className={quietButton} onClick={() => setEditing(p)}>
                Edit
              </button>
              <button
                type="button"
                className={quietButton}
                onClick={() =>
                  void change(
                    p,
                    { method: 'PATCH', body: JSON.stringify({ active: !p.active }) },
                    p.active ? 'Paused' : 'Taking bookings again',
                  )
                }
              >
                {p.active ? 'Pause' : 'Resume'}
              </button>
              <button type="button" className={quietButton} onClick={() => setDeleting(p)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {editing && (
        <PageDialog
          page={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => void load()}
        />
      )}
      {deleting && (
        <Dialog
          title={`Delete “${deleting.title}”?`}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button type="button" className={quietButton} onClick={() => setDeleting(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="rounded-full bg-red-700 px-5 py-2 text-sm font-medium text-white hover:bg-red-800"
                onClick={() => {
                  setDeleting(null);
                  void change(deleting, { method: 'DELETE' }, 'Deleted');
                }}
              >
                Delete
              </button>
            </>
          }
        >
          <p className="text-sm">
            Its link stops working. Appointments already booked stay in your calendar.
          </p>
        </Dialog>
      )}
    </PageFrame>
  );
}
