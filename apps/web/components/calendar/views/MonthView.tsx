'use client';

import { format, getWeek, isSameDay, isSameMonth, parseISO } from 'date-fns';
import { CheckCircle2Icon, CircleIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { eventBlock, resolveRsvpVisuals } from '@/components/calendar/events/rsvpVisuals';
import { isPast } from '@/lib/events/day';
import { layoutMonthWeek } from '@/lib/events/month-lanes';
import { moveByDays } from '@/lib/events/move';
import { dayKey, useDayDrag } from '@/lib/hooks/useDayDrag';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { useNow } from '@/lib/hooks/useNow';
import { generateMonthGrid } from '@/lib/month-grid';
import { formatTime, useSettings } from '@/lib/settings/useSettings';
import type { ViewProps } from './view-props';

const LINE = 22;
/** Room above the events for the day number. */
const TOP = 34;

export function MonthView({
  date,
  events,
  onSelectDate,
  onCreateEvent,
  onMoveEvent,
  onOpenEvent,
  onOpenDayPopover,
}: ViewProps & { onOpenDayPopover?: (d: Date, rect: DOMRect) => void }) {
  const { weekStart, showWeekends, showWeekNumbers, timeFormat, dimPastEvents } =
    useSettings().settings;
  const isMobile = useIsMobile();
  const now = useNow();

  const weeks = useMemo(() => {
    const cells = generateMonthGrid(date, undefined, weekStart).map((c) => c.date);
    return (
      Array.from({ length: 6 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
        // Only the weeks this month is in: four, five or six.
        .filter((week) => week.some((d) => isSameMonth(d, date)))
        .map((week) => week.filter((d) => showWeekends || (d.getDay() !== 0 && d.getDay() !== 6)))
    );
  }, [date, weekStart, showWeekends]);

  // As many events per day as the window has room for.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [bodyHeight, setBodyHeight] = useState(0);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setBodyHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const lines = Math.max(
    isMobile ? 2 : 3,
    Math.floor((bodyHeight / weeks.length - TOP - 2) / LINE),
  );

  const drag = useDayDrag({
    onMove: (ev, by) => onMoveEvent?.(moveByDays(ev, by)),
    onCreate: (first, last) => onCreateEvent?.({ start: first, end: last, allDay: true }),
  });

  const columns = `repeat(${weeks[0]!.length}, minmax(0, 1fr))`;
  const weekNumbers = showWeekNumbers && !isMobile;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--gcal-border)] bg-[var(--bg-surface)]">
      <div className={`grid ${weekNumbers ? 'pl-8' : ''}`} style={{ gridTemplateColumns: columns }}>
        {weeks[0]!.map((d) => (
          <div
            key={d.getDay()}
            className="border-l border-[var(--gcal-border)] pt-2 text-center text-xs font-medium text-[var(--gcal-text-muted)] first:border-l-0"
          >
            <span className="sm:hidden">{format(d, 'EEEEE')}</span>
            <span className="hidden sm:inline">{format(d, 'EEE')}</span>
          </div>
        ))}
      </div>

      <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {weeks.map((week) => {
          const { visible, hidden } = layoutMonthWeek(week, events, lines);
          return (
            <div
              key={dayKey(week[0]!)}
              className="flex flex-1 border-b border-[var(--gcal-border)] last:border-b-0"
              style={{ minHeight: TOP + LINE * (isMobile ? 2 : 3) }}
            >
              {weekNumbers && (
                <div className="w-8 shrink-0 pt-2 text-center text-[11px] text-[var(--gcal-text-muted)]">
                  {getWeek(week[0]!, { weekStartsOn: weekStart, firstWeekContainsDate: 4 })}
                </div>
              )}
              <div className="relative min-w-0 flex-1">
                <div className="absolute inset-0 grid" style={{ gridTemplateColumns: columns }}>
                  {week.map((d) => {
                    const isToday = isSameDay(d, now);
                    return (
                      <div
                        key={dayKey(d)}
                        data-day={dayKey(d)}
                        onPointerDown={(e) => drag.begin(e, null)}
                        onClick={() => {
                          if (!drag.wasDragged()) onCreateEvent?.({ start: d, allDay: true });
                        }}
                        className={`border-l border-[var(--gcal-border)] pt-1 text-center first:border-l-0 ${drag.isOver(d) ? 'bg-blue-50 dark:bg-blue-950' : ''}`}
                      >
                        <button
                          type="button"
                          aria-label={format(d, 'EEEE, MMMM d')}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDate?.(d);
                          }}
                          className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-xs font-medium ${
                            isToday
                              ? 'bg-[#1a73e8] text-white'
                              : `hover:bg-[var(--gcal-bg-hover)] ${isSameMonth(d, date) ? 'text-[var(--gcal-text)]' : 'text-[var(--gcal-text-muted)]'}`
                          }`}
                        >
                          {d.getDate() === 1 && !isMobile ? format(d, 'MMM d') : format(d, 'd')}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div
                  className="pointer-events-none absolute inset-x-0 grid"
                  style={{ top: TOP, gridTemplateColumns: columns, gridAutoRows: `${LINE}px` }}
                >
                  {visible.map((i) => {
                    const ev = i.event;
                    const start = parseISO(ev.start);
                    const Icon = ev.completedAt ? CheckCircle2Icon : CircleIcon;
                    const past = dimPastEvents && isPast(ev, now);
                    const look = eventBlock(ev, past);
                    return (
                      <button
                        key={`${ev.id}-${i.startCol}`}
                        type="button"
                        title={ev.title}
                        onPointerDown={(e) => drag.begin(e, ev)}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!drag.wasDragged())
                            onOpenEvent(ev.id, e.currentTarget.getBoundingClientRect());
                        }}
                        className={[
                          'pointer-events-auto mx-0.5 mb-0.5 flex min-w-0 items-center gap-1 overflow-hidden px-1.5 text-left text-xs sm:mx-1',
                          drag.dragging?.id === ev.id
                            ? 'opacity-40'
                            : past && !i.bar
                              ? 'opacity-70'
                              : '',
                          i.bar
                            ? `${look.textClass} font-medium ${i.continuesFromPrevWeek ? '' : 'rounded-l-md'} ${i.continuesToNextWeek ? '' : 'rounded-r-md'}`
                            : 'rounded-md text-[var(--gcal-text)] hover:bg-[var(--gcal-bg-hover)]',
                        ].join(' ')}
                        style={{
                          ...(i.bar ? look.style : {}),
                          gridColumn: `${i.startCol + 1} / ${i.endColExclusive + 1}`,
                          gridRow: i.lane + 1,
                        }}
                      >
                        {ev.isTask ? (
                          <Icon
                            size={12}
                            className="shrink-0"
                            aria-hidden="true"
                            style={i.bar ? undefined : { color: ev.color }}
                          />
                        ) : (
                          !i.bar && (
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={
                                resolveRsvpVisuals(ev).isOutline
                                  ? { border: `1px solid ${ev.color}` }
                                  : { background: ev.color }
                              }
                            />
                          )
                        )}
                        {!ev.allDay && (
                          <span className="hidden shrink-0 sm:inline">
                            {formatTime(start, timeFormat, true)}
                          </span>
                        )}
                        <span
                          className={`truncate ${i.bar ? '' : 'font-medium'} ${look.titleClass}`}
                        >
                          {ev.title}
                        </span>
                      </button>
                    );
                  })}
                  {hidden.map((n, col) =>
                    n > 0 ? (
                      <button
                        key={`more-${col}`}
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDayPopover?.(week[col]!, e.currentTarget.getBoundingClientRect());
                        }}
                        className="pointer-events-auto mx-0.5 mb-0.5 truncate rounded-md px-1.5 text-left text-xs font-medium text-[var(--gcal-text)] hover:bg-[var(--gcal-bg-hover)] sm:mx-1"
                        style={{ gridColumn: col + 1, gridRow: lines }}
                      >
                        <span className="sm:hidden">+{n}</span>
                        <span className="hidden sm:inline">{n} more</span>
                      </button>
                    ) : null,
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
