'use client';

import { addDays, addMinutes, format, isSameDay, max, min, startOfDay } from 'date-fns';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { quietButton } from '@/components/ui/Dialog';
import { type FreeBusy, freeBusy } from '@/lib/api/events';
import { overlaps, suggestTimes } from '@/lib/events/free-slots';
import { atMinutes } from '@/lib/events/move';
import { toInstant, type When, withInstant } from '@/lib/events/when';
import { formatTime, useSettings } from '@/lib/settings/useSettings';

const HOUR = 32;
const PX_PER_MIN = HOUR / 60;
const DAYS = 7;

/** Everybody's busy time side by side, to pick a slot that suits them all. */
export function FindTime(props: {
  me: string;
  guests: string[];
  when: When;
  /** The event being edited, which must not clash with itself. */
  excludeEventId?: string;
  onChange: (w: When) => void;
}) {
  const { me, guests, when, excludeEventId, onChange } = props;
  const { timeFormat, defaultDuration } = useSettings().settings;
  const start = toInstant(when.start, when.timeZone);
  const end = toInstant(when.end, when.timeZone);
  const minutes = when.allDay
    ? defaultDuration
    : Math.min(
        24 * 60,
        Math.max(15, (end.getTime() - start.getTime()) / 60_000 || defaultDuration),
      );
  const [day, setDay] = useState(() =>
    startOfDay(Number.isNaN(start.getTime()) ? new Date() : start),
  );

  const emails = useMemo(() => [...new Set([me, ...guests])].filter(Boolean), [me, guests]);
  const query = `${emails.join()}|${day.getTime()}`;
  const [answer, setAnswer] = useState<{ query: string; people: FreeBusy[] | null } | null>(null);
  useEffect(() => {
    let current = true;
    freeBusy(emails, day, addDays(day, DAYS), excludeEventId)
      .then((people) => current && setAnswer({ query, people }))
      .catch(() => current && setAnswer({ query, people: null }));
    return () => {
      current = false;
    };
    // `query` stands for the addresses and the day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  const people = answer?.query === query ? answer.people : undefined;

  const allBusy = (people ?? []).flatMap((p) => p.busy);
  const suggestions = people ? suggestTimes(allBusy, max([day, new Date()]), minutes, DAYS) : [];
  const pick = (at: Date) => onChange(withInstant(when, at, minutes));
  const next = addDays(day, 1);
  const clash = !when.allDay && people && overlaps(allBusy, start, end);

  const place = (from: Date, to: Date) => {
    const [a, b] = [max([from, day]), min([to, next])];
    if (b <= a) return null;
    const top = (a.getHours() * 60 + a.getMinutes()) * PX_PER_MIN;
    return { top, height: Math.max(6, ((b.getTime() - a.getTime()) / 60_000) * PX_PER_MIN) };
  };

  return (
    <div className="space-y-3 pt-4">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Previous day"
          onClick={() => setDay(addDays(day, -1))}
          className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
        >
          <ChevronLeftIcon size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Next day"
          onClick={() => setDay(next)}
          className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
        >
          <ChevronRightIcon size={18} aria-hidden="true" />
        </button>
        <span className="ml-1 text-sm font-medium">{format(day, 'EEEE, MMMM d')}</span>
      </div>

      {people === null && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Free and busy times could not be loaded.
        </p>
      )}
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-sm text-[var(--gcal-text-muted)]">Free for everyone:</span>
          {suggestions.map((s) => (
            <button
              key={s.getTime()}
              type="button"
              className={quietButton}
              onClick={() => {
                pick(s);
                setDay(startOfDay(s));
              }}
            >
              {format(s, 'EEE')} {formatTime(s, timeFormat)}
            </button>
          ))}
        </div>
      )}
      {clash && (
        <p role="status" className="text-sm text-[var(--gcal-text)]">
          Someone is busy at the time you picked.
        </p>
      )}

      <div className="overflow-x-auto rounded-md border border-[var(--gcal-border)]">
        <div style={{ minWidth: 56 + emails.length * 110 }}>
          <div className="flex border-b border-[var(--gcal-border)] pl-14">
            {emails.map((email) => {
              const p = people?.find((x) => x.email === email);
              return (
                <div key={email} className="min-w-0 flex-1 px-2 py-2 text-xs">
                  <div className="truncate font-medium" title={email}>
                    {email === me ? 'You' : email}
                  </div>
                  {p && !p.known && (
                    <div className="text-[var(--gcal-text-muted)]">Not shared with you</div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="max-h-96 overflow-y-auto" ref={scrollToMorning}>
            <div className="relative flex pl-14" style={{ height: 24 * HOUR }}>
              {Array.from({ length: 24 }, (_, h) => (
                <div
                  key={h}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 border-t border-[var(--gcal-border)] pl-1 text-[11px] text-[var(--gcal-text-muted)] first:border-t-0"
                  style={{ top: h * HOUR }}
                >
                  {formatTime(atMinutes(day, h * 60), timeFormat, true)}
                </div>
              ))}
              {emails.map((email) => (
                <div
                  key={email}
                  className="relative min-w-0 flex-1 cursor-pointer border-l border-[var(--gcal-border)]"
                  onClick={(e) => {
                    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                    pick(atMinutes(day, Math.floor(y / PX_PER_MIN / 30) * 30));
                  }}
                >
                  {people
                    ?.find((p) => p.email === email)
                    ?.busy.map((b) => {
                      const box = place(new Date(b.start), new Date(b.end));
                      return (
                        box && (
                          <div
                            key={b.start}
                            className="absolute inset-x-1 rounded bg-gray-300 dark:bg-gray-600"
                            style={box}
                          />
                        )
                      );
                    })}
                </div>
              ))}
              {!when.allDay &&
                !Number.isNaN(start.getTime()) &&
                (isSameDay(start, day) || (start < next && end > day)) && (
                  <div
                    className="pointer-events-none absolute right-0 left-14 rounded border-2 border-[#0B57D0] bg-[#0B57D0]/10"
                    style={place(start, addMinutes(start, minutes)) ?? { display: 'none' }}
                  />
                )}
            </div>
          </div>
        </div>
      </div>
      <p className="text-sm text-[var(--gcal-text-muted)]">
        You see when someone is busy if they shared a calendar with you.
      </p>
    </div>
  );
}

function scrollToMorning(el: HTMLDivElement | null) {
  if (el && el.scrollTop === 0) el.scrollTop = 8 * HOUR;
}
