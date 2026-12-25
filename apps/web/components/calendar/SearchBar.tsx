'use client';

import { format } from 'date-fns';
import { ArrowLeftIcon, SearchIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { type ApiEvent, apiEventToCalendarEvent } from '@/lib/api/events';
import { formatTime, useSettings } from '@/lib/settings/useSettings';

/** An all-day event has no time of day to show ("00:00" would be wrong). */
export function formatSearchResultWhen(
  ev: CalendarEvent,
  timeFormat: '12h' | '24h' = '24h',
): string {
  if (ev.allDay)
    return `${format(new Date(`${(ev.startDate ?? ev.start).slice(0, 10)}T12:00:00`), 'MMM d, yyyy')} · All day`;
  const start = new Date(ev.start);
  return `${format(start, 'MMM d, yyyy')} · ${formatTime(start, timeFormat)}`;
}

export function SearchBar(props: { onPick: (ev: CalendarEvent, rect: DOMRect) => void }) {
  const { onPick } = props;
  const { timeFormat } = useSettings().settings;
  const [query, setQuery] = useState('');
  // On a phone the field covers the header row while it is used.
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<{ q: string; events: CalendarEvent[] | null } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const q = query.trim();

  useEffect(() => {
    if (!q) return;
    let current = true;
    const timer = setTimeout(() => {
      apiFetch<ApiEvent[]>(`/v1/events/search?${new URLSearchParams({ q }).toString()}`)
        .then((d) => current && setAnswer({ q, events: d.map((e) => apiEventToCalendarEvent(e)) }))
        .catch(() => current && setAnswer({ q, events: null }));
    }, 300);
    return () => {
      // An older answer that arrives late is dropped.
      current = false;
      clearTimeout(timer);
    };
  }, [q]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setExpanded(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const reset = () => {
    setQuery('');
    setOpen(false);
    setExpanded(false);
  };
  const results = answer?.q === q ? answer.events : undefined;

  return (
    <div ref={containerRef} className="sm:relative">
      <button
        type="button"
        aria-label="Search"
        onClick={() => {
          setExpanded(true);
          setTimeout(() => inputRef.current?.focus(), 0);
        }}
        className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)] sm:hidden"
      >
        <SearchIcon size={18} aria-hidden="true" />
      </button>

      <div
        role="search"
        className={[
          'items-center gap-2 bg-[var(--bg-app)]',
          expanded ? 'absolute inset-x-0 top-0 z-50 flex h-13 px-2' : 'hidden',
          'sm:static sm:flex sm:h-9 sm:rounded-full sm:bg-[var(--gcal-bg-hover)] sm:px-3 sm:focus-within:ring-2 sm:focus-within:ring-[#0B57D0]',
        ].join(' ')}
      >
        <button
          type="button"
          aria-label="Close search"
          onClick={reset}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full sm:hidden"
        >
          <ArrowLeftIcon size={18} aria-hidden="true" />
        </button>
        <SearchIcon
          size={16}
          className="hidden shrink-0 text-[var(--gcal-text-muted)] sm:block"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id="event-search"
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Search events"
          placeholder="Search events"
          maxLength={100}
          value={query}
          className="min-w-0 flex-1 bg-transparent text-base text-[var(--gcal-text)] placeholder:text-[var(--gcal-text-muted)] focus:outline-none sm:w-36 sm:text-sm lg:w-52"
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            reset();
            e.currentTarget.blur();
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-[var(--gcal-border)]"
          >
            <XIcon size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {open && q && (
        <div className="absolute inset-x-2 top-13 z-50 max-h-[70dvh] overflow-y-auto rounded-2xl border border-[var(--gcal-border)] bg-[var(--bg-surface)] py-2 shadow-xl sm:inset-x-auto sm:top-11 sm:right-0 sm:w-96">
          {!results && (
            <p role="status" className="px-4 py-3 text-sm text-[var(--gcal-text-muted)]">
              {results === null ? 'Search did not work. Please try again.' : 'Searching…'}
            </p>
          )}
          {results?.length === 0 && (
            <p role="status" className="px-4 py-3 text-sm text-[var(--gcal-text-muted)]">
              No events match “{q}”
            </p>
          )}
          {results?.map((ev) => (
            <button
              key={ev.id}
              type="button"
              className="flex w-full items-start gap-3 px-4 py-2 text-left hover:bg-[var(--gcal-bg-hover)]"
              onClick={(e) => {
                onPick(ev, e.currentTarget.getBoundingClientRect());
                reset();
              }}
            >
              <span
                aria-hidden="true"
                className="mt-1 h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: ev.color }}
              />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{ev.title}</span>
                <span className="block text-xs text-[var(--gcal-text-muted)]">
                  {formatSearchResultWhen(ev, timeFormat)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
