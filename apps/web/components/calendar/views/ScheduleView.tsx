'use client';

import { addDays, addMonths, format, isSameDay, parseISO, startOfDay } from 'date-fns';
import { CheckCircle2Icon, CircleIcon } from 'lucide-react';
import { useMemo } from 'react';
import { resolveRsvpVisuals } from '@/components/calendar/events/rsvpVisuals';
import { compareEventsInDayBucket, eventsForDay } from '@/lib/events/day';
import { dayKey } from '@/lib/hooks/useDayDrag';
import { useNow } from '@/lib/hooks/useNow';
import { formatTime, useSettings } from '@/lib/settings/useSettings';
import type { ViewProps } from './view-props';

/** A month of events as a list, from the chosen day on. Days without events are left out. */
export function ScheduleView({
  date,
  events,
  onOpenEvent,
  onSelectDate,
  onCreateEvent,
}: ViewProps) {
  const { timeFormat, dimPastEvents } = useSettings().settings;
  const now = useNow();
  const first = startOfDay(date).getTime();

  const days = useMemo(() => {
    const out: { day: Date; events: CalendarEvent[] }[] = [];
    const end = addMonths(first, 1);
    for (let day = new Date(first); day < end; day = addDays(day, 1)) {
      const list = eventsForDay(events, day).sort(compareEventsInDayBucket);
      if (list.length > 0) out.push({ day, events: list });
    }
    return out;
  }, [events, first]);

  const when = (ev: CalendarEvent, day: Date) => {
    if (ev.allDay) return 'All day';
    const [s, e] = [parseISO(ev.start), parseISO(ev.end)];
    const starts = isSameDay(s, day);
    const ends = isSameDay(e, day) || e.getTime() === addDays(day, 1).getTime();
    if (starts && ends) return `${formatTime(s, timeFormat)} – ${formatTime(e, timeFormat)}`;
    if (starts) return `From ${formatTime(s, timeFormat)}`;
    return ends ? `Until ${formatTime(e, timeFormat)}` : 'All day';
  };

  if (days.length === 0)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--gcal-border)] bg-[var(--bg-surface)] p-8 text-center">
        <p className="text-sm text-[var(--gcal-text)]">
          Nothing planned from {format(first, 'MMMM d')} to{' '}
          {format(addDays(addMonths(first, 1), -1), 'MMMM d')}.
        </p>
        {onCreateEvent && (
          <button
            type="button"
            onClick={() => onCreateEvent({ start: new Date(first), allDay: true })}
            className="rounded-full px-4 py-2 text-sm font-medium text-[#0B57D0] hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-gray-700"
          >
            Create an event
          </button>
        )}
      </div>
    );

  return (
    <div className="h-full overflow-y-auto rounded-2xl border border-[var(--gcal-border)] bg-[var(--bg-surface)]">
      <ul>
        {days.map(({ day, events: list }) => {
          const isToday = isSameDay(day, now);
          return (
            <li
              key={dayKey(day)}
              className="flex gap-2 border-b border-[var(--gcal-border)] px-3 py-2 last:border-b-0 sm:gap-4 sm:px-4"
            >
              <button
                type="button"
                onClick={() => onSelectDate?.(day)}
                aria-label={format(day, 'EEEE, MMMM d')}
                className="flex h-9 w-24 shrink-0 items-center gap-2 text-left sm:w-32"
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg ${isToday ? 'bg-[#1a73e8] text-white' : 'text-[var(--gcal-text)] hover:bg-[var(--gcal-bg-hover)]'}`}
                >
                  {format(day, 'd')}
                </span>
                <span
                  className={`text-xs ${isToday ? 'font-medium text-[var(--gcal-blue)]' : 'text-[var(--gcal-text-muted)]'}`}
                >
                  {format(day, 'MMM, EEE')}
                </span>
              </button>
              <ul className="min-w-0 flex-1">
                {list.map((ev) => {
                  const rv = resolveRsvpVisuals(ev);
                  const Icon = ev.completedAt ? CheckCircle2Icon : CircleIcon;
                  const past = dimPastEvents && !ev.allDay && parseISO(ev.end) < now;
                  return (
                    <li key={ev.id}>
                      <button
                        type="button"
                        onClick={(e) => onOpenEvent(ev.id, e.currentTarget.getBoundingClientRect())}
                        className={`flex min-h-9 w-full items-center gap-3 rounded-md px-2 py-1 text-left text-sm text-[var(--gcal-text)] hover:bg-[var(--gcal-bg-hover)] ${past ? 'opacity-70' : ''}`}
                      >
                        {ev.isTask ? (
                          <Icon
                            size={14}
                            aria-hidden="true"
                            className="shrink-0"
                            style={{ color: ev.color }}
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={
                              rv.isDeclined
                                ? { border: `2px solid ${ev.color}` }
                                : { background: ev.color }
                            }
                          />
                        )}
                        <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-4">
                          <span className="block text-xs text-[var(--gcal-text-muted)] sm:w-36 sm:shrink-0 sm:text-sm">
                            {when(ev, day)}
                          </span>
                          <span className="block min-w-0 truncate">
                            <span className={`font-medium ${rv.titleClass}`}>{ev.title}</span>
                            {ev.location && (
                              <span className="text-[var(--gcal-text-muted)]"> {ev.location}</span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
