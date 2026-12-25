'use client';

import { addDays, format, getWeek, isSameDay, parseISO, startOfDay } from 'date-fns';
import { CheckCircle2Icon, CircleIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { eventBlock } from '@/components/calendar/events/rsvpVisuals';
import {
  DAY_VIEW_GUTTER_PX,
  DAY_VIEW_GUTTER_PX_MOBILE,
  DAY_VIEW_PX_PER_HOUR,
  DAY_VIEW_PX_PER_MIN,
} from '@/constants';
import { eventsForDay, isPast } from '@/lib/events/day';
import { buildWeekBarLayout } from '@/lib/events/month-week-segments';
import { atMinutes, moveByDays, moveTo } from '@/lib/events/move';
import { layoutOverlappingEvents } from '@/lib/events/overlap-layout';
import { dayKey, useDayDrag } from '@/lib/hooks/useDayDrag';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { useNow } from '@/lib/hooks/useNow';
import { formatTime, useSettings } from '@/lib/settings/useSettings';
import type { ViewProps } from './view-props';

const SNAP_MIN = 15;
const DAY_MIN = 24 * 60;
const GRID_HEIGHT = 24 * DAY_VIEW_PX_PER_HOUR;
const HOURS = Array.from({ length: 24 }, (_, i) => i);
/** All-day rows shown before "more" is needed. */
const ALL_DAY_ROWS = 3;

const snap = (min: number) => Math.round(min / SNAP_MIN) * SNAP_MIN;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function zoneLabel(d: Date, timeZone?: string) {
  return (
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
      .formatToParts(d)
      .find((p) => p.type === 'timeZoneName')?.value ?? ''
  );
}

function hourLabel(d: Date, timeFormat: '12h' | '24h', timeZone?: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: timeFormat === '24h' ? '2-digit' : 'numeric',
    minute: '2-digit',
    hourCycle: timeFormat === '24h' ? 'h23' : 'h12',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  if (timeFormat === '24h') return `${get('hour')}:${get('minute')}`;
  const minute = get('minute');
  return `${get('hour')}${minute === '00' ? '' : `:${minute}`} ${get('dayPeriod')}`;
}

type Drag =
  | { mode: 'create'; day: number; from: number; to: number }
  | { mode: 'move' | 'resize'; next: CalendarEvent };

export function TimeGrid({
  days,
  events,
  onOpenEvent,
  onCreateEvent,
  onMoveEvent,
  onSelectDate,
  allDayTestId,
}: Omit<ViewProps, 'date'> & { days: Date[]; allDayTestId?: string }) {
  const { settings } = useSettings();
  const { timeFormat, secondaryTimeZone, dimPastEvents, showWeekNumbers, weekStart } = settings;
  const isMobile = useIsMobile();
  const now = useNow();
  const second = !isMobile && secondaryTimeZone ? secondaryTimeZone : null;
  const labelPx = isMobile ? DAY_VIEW_GUTTER_PX_MOBILE : DAY_VIEW_GUTTER_PX;
  const gutterPx = second ? labelPx * 2 : labelPx;
  const gridTemplate = `${gutterPx}px repeat(${days.length}, minmax(0, 1fr))`;
  const colTemplate = `repeat(${days.length}, minmax(0, 1fr))`;

  const positionedByDay = useMemo(() => {
    const timed = events.filter((e) => !e.allDay);
    return days.map((day) => layoutOverlappingEvents(eventsForDay(timed, day), day));
  }, [events, days]);

  // ── All-day row ────────────────────────────────────────────────────────────
  const [allDayExpanded, setAllDayExpanded] = useState(false);
  const { segments, laneCount } = useMemo(
    () =>
      buildWeekBarLayout(
        days,
        events.filter((e) => e.allDay),
      ),
    [events, days],
  );
  const rows = allDayExpanded || laneCount <= ALL_DAY_ROWS ? laneCount : ALL_DAY_ROWS - 1;
  const hiddenOn = (col: number) =>
    segments.filter((s) => s.lane >= rows && col >= s.startCol && col < s.endColExclusive).length;
  const dayDrag = useDayDrag({
    onMove: (ev, by) => onMoveEvent?.(moveByDays(ev, by)),
    onCreate: (first, last) => onCreateEvent?.({ start: first, end: last, allDay: true }),
  });

  // ── Dragging in the grid ───────────────────────────────────────────────────
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  /** The click that ends a drag must not also open the event. */
  const draggedRef = useRef(false);
  useEffect(() => () => stopRef.current?.(), []);

  const pointAt = useCallback(
    (x: number, y: number) => {
      const r = columnsRef.current!.getBoundingClientRect();
      return {
        day: clamp(Math.floor(((x - r.left) / (r.width || 1)) * days.length), 0, days.length - 1),
        min: clamp((y - r.top) / DAY_VIEW_PX_PER_MIN, 0, DAY_MIN),
      };
    },
    [days.length],
  );

  const begin = (e: React.PointerEvent, mode: Drag['mode'], ev?: CalendarEvent) => {
    // On a touch screen the same gesture scrolls, so a finger only taps.
    if (e.button !== 0 || e.pointerType === 'touch') return;
    if (mode === 'create' ? !onCreateEvent : !ev?.canEdit || !onMoveEvent) return;
    e.stopPropagation();
    const origin = pointAt(e.clientX, e.clientY);
    const [x0, y0] = [e.clientX, e.clientY];
    draggedRef.current = false;

    const at = (x: number, y: number): Drag => {
      const p = pointAt(x, y);
      if (mode === 'create' || !ev) {
        const a = Math.floor(origin.min / SNAP_MIN) * SNAP_MIN;
        const b = snap(p.min);
        return {
          mode: 'create',
          day: origin.day,
          from: Math.min(a, b),
          to: Math.max(b, a + SNAP_MIN, Math.min(a, b) + SNAP_MIN),
        };
      }
      const start = parseISO(ev.start);
      if (mode === 'resize') {
        const end = atMinutes(days[p.day]!, snap(p.min));
        const least = start.getTime() + SNAP_MIN * 60_000;
        return {
          mode,
          next: { ...ev, end: new Date(Math.max(end.getTime(), least)).toISOString() },
        };
      }
      const byDays = Math.round(
        (startOfDay(days[p.day]!).getTime() - startOfDay(days[origin.day]!).getTime()) / 86_400_000,
      );
      const minutes = start.getHours() * 60 + start.getMinutes();
      const moved = p.min - origin.min;
      // Snap where the event starts, so one at 9:10 can be put back on the quarter.
      const to = Math.abs(moved) < SNAP_MIN / 2 ? minutes : snap(minutes + moved);
      return { mode: 'move', next: moveTo(ev, atMinutes(addDays(start, byDays), to)) };
    };

    const move = (m: PointerEvent) => {
      if (!draggedRef.current && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      draggedRef.current = true;
      const box = scrollRef.current?.getBoundingClientRect();
      if (box && scrollRef.current) {
        if (m.clientY > box.bottom - 32) scrollRef.current.scrollTop += 12;
        else if (m.clientY < box.top + 96) scrollRef.current.scrollTop -= 12;
      }
      dragRef.current = at(m.clientX, m.clientY);
      setDrag(dragRef.current);
    };
    let settle: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      stopRef.current?.();
      stopRef.current = null;
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      settle = setTimeout(() => (draggedRef.current = false), 0);
      return d;
    };
    const up = () => {
      const d = stop();
      if (!d) return;
      if (d.mode === 'create') {
        const day = days[d.day]!;
        onCreateEvent?.({ start: atMinutes(day, d.from), end: atMinutes(day, d.to) });
      } else if (d.next.start !== ev!.start || d.next.end !== ev!.end) onMoveEvent?.(d.next);
    };
    const cancel = () => void stop();
    const key = (k: KeyboardEvent) => {
      if (k.key !== 'Escape') return;
      cancel();
      // The button is still down. Letting go ends in a click, which must not
      // open anything either.
      clearTimeout(settle);
      draggedRef.current = true;
      window.addEventListener(
        'pointerup',
        () => setTimeout(() => (draggedRef.current = false), 0),
        { once: true },
      );
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    stopRef.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
    };
  };

  // Open where the day is: an hour before now, or 7 AM on other days.
  useEffect(() => {
    if (!scrollRef.current) return;
    const today = new Date();
    const hour = days.some((d) => isSameDay(d, today)) ? Math.max(0, today.getHours() - 1) : 7;
    scrollRef.current.scrollTop = Math.min(hour, 14) * DAY_VIEW_PX_PER_HOUR;
    // Once: moving to the next week keeps the position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const timeText = (ev: CalendarEvent) =>
    `${formatTime(parseISO(ev.start), timeFormat, true)} – ${formatTime(parseISO(ev.end), timeFormat, true)}`;

  const block = (ev: CalendarEvent, height: number) => {
    const look = eventBlock(ev, dimPastEvents && isPast(ev, now));
    const Icon = ev.isTask ? (ev.completedAt ? CheckCircle2Icon : CircleIcon) : null;
    const oneLine = height < 36;
    return (
      <div
        className={`h-full overflow-hidden rounded-md px-1.5 text-left text-xs leading-4 ${oneLine ? 'flex items-center gap-1' : 'py-1'} ${look.textClass}`}
        style={look.style}
      >
        <div className={`flex min-w-0 items-center gap-1 font-medium ${look.titleClass}`}>
          {Icon && <Icon size={12} className="shrink-0" aria-hidden="true" />}
          <span className="truncate">{ev.title}</span>
        </div>
        <div className="truncate">
          {oneLine ? formatTime(parseISO(ev.start), timeFormat, true) : timeText(ev)}
        </div>
        {height >= 64 && ev.location && <div className="truncate">{ev.location}</div>}
      </div>
    );
  };

  const moving = drag && drag.mode !== 'create' ? drag.next : null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--gcal-border)] bg-[var(--bg-surface)]">
      {/* One scroll container, so the header and the grid always have the same width. */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto print:overflow-visible"
        style={{ scrollbarGutter: 'stable' }}
      >
        <div className="sticky top-0 z-20 border-b border-[var(--gcal-border)] bg-[var(--bg-surface)]">
          <div className="grid" style={{ gridTemplateColumns: gridTemplate }}>
            <div className="flex items-end justify-end gap-1 pr-1 pb-1 text-[10px] whitespace-nowrap text-[var(--gcal-text-muted)] sm:pr-2 sm:text-[11px]">
              {showWeekNumbers && !isMobile && days.length > 1 ? (
                <span title="Week number">
                  W{getWeek(days[0]!, { weekStartsOn: weekStart, firstWeekContainsDate: 4 })}
                </span>
              ) : second ? (
                <>
                  <span className="flex-1 text-right">{zoneLabel(days[0]!, second)}</span>
                  <span className="flex-1 text-right">{zoneLabel(days[0]!)}</span>
                </>
              ) : (
                <span>{zoneLabel(days[0]!)}</span>
              )}
            </div>
            {days.map((day) => {
              const isToday = isSameDay(day, now);
              return (
                <div key={dayKey(day)} className="flex flex-col items-center py-2">
                  <span
                    className={`text-xs font-medium ${isToday ? 'text-[var(--gcal-blue)]' : 'text-[var(--gcal-text-muted)]'}`}
                  >
                    <span className={days.length > 4 ? 'sm:hidden' : 'hidden'}>
                      {format(day, 'EEEEE')}
                    </span>
                    <span className={days.length > 4 ? 'hidden sm:inline' : ''}>
                      {format(day, 'EEE')}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={format(day, 'EEEE, MMMM d')}
                    onClick={() => onSelectDate?.(day)}
                    className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-full text-base sm:h-10 sm:w-10 sm:text-xl ${
                      isToday
                        ? 'bg-[#1a73e8] font-medium text-white'
                        : 'text-[var(--gcal-text)] hover:bg-[var(--gcal-bg-hover)]'
                    }`}
                  >
                    {format(day, 'd')}
                  </button>
                </div>
              );
            })}
          </div>

          {laneCount > 0 && (
            <div
              data-testid={allDayTestId}
              className="grid"
              style={{ gridTemplateColumns: gridTemplate }}
            >
              <div className="pt-1 pr-1 text-right text-[10px] whitespace-nowrap text-[var(--gcal-text-muted)] sm:pr-2 sm:text-[11px]">
                all-day
              </div>
              <div className="relative pb-1" style={{ gridColumn: `2 / span ${days.length}` }}>
                <div
                  className="absolute inset-0 grid"
                  style={{ gridTemplateColumns: colTemplate }}
                  aria-hidden="true"
                >
                  {days.map((day) => (
                    <div
                      key={dayKey(day)}
                      data-day={dayKey(day)}
                      onPointerDown={(e) => dayDrag.begin(e, null)}
                      onClick={() => {
                        if (!dayDrag.wasDragged()) onCreateEvent?.({ start: day, allDay: true });
                      }}
                      className={`border-l border-[var(--gcal-border)] ${dayDrag.isOver(day) ? 'bg-blue-100 dark:bg-blue-950' : ''}`}
                    />
                  ))}
                </div>
                <div
                  className="pointer-events-none relative grid gap-y-0.5 pt-0.5"
                  style={{ gridTemplateColumns: colTemplate, gridAutoRows: '20px' }}
                >
                  {segments
                    .filter((s) => s.lane < rows)
                    .map((s) => {
                      const look = eventBlock(s.event, dimPastEvents && isPast(s.event, now));
                      return (
                        <button
                          key={s.event.id}
                          type="button"
                          onPointerDown={(e) => dayDrag.begin(e, s.event)}
                          onClick={(e) => {
                            if (!dayDrag.wasDragged())
                              onOpenEvent(s.event.id, e.currentTarget.getBoundingClientRect());
                          }}
                          className={`pointer-events-auto mx-0.5 truncate px-2 text-left text-xs leading-5 font-medium ${look.textClass} ${s.continuesFromPrevWeek ? '' : 'rounded-l-md'} ${s.continuesToNextWeek ? '' : 'rounded-r-md'} ${dayDrag.dragging?.id === s.event.id ? 'opacity-50' : ''}`}
                          style={{
                            ...look.style,
                            gridColumn: `${s.startCol + 1} / ${s.endColExclusive + 1}`,
                            gridRow: s.lane + 1,
                          }}
                        >
                          <span className={look.titleClass}>{s.event.title}</span>
                        </button>
                      );
                    })}
                  {rows < laneCount &&
                    days.map((day, col) =>
                      hiddenOn(col) > 0 ? (
                        <button
                          key={`more-${dayKey(day)}`}
                          type="button"
                          onClick={() => setAllDayExpanded(true)}
                          className="pointer-events-auto truncate px-2 text-left text-xs font-medium text-[var(--gcal-text)] hover:underline"
                          style={{ gridColumn: col + 1, gridRow: rows + 1 }}
                        >
                          {hiddenOn(col)} more
                        </button>
                      ) : null,
                    )}
                </div>
                {allDayExpanded && laneCount > ALL_DAY_ROWS && (
                  <button
                    type="button"
                    onClick={() => setAllDayExpanded(false)}
                    className="relative px-2 text-xs font-medium text-[var(--gcal-text)] hover:underline"
                  >
                    Show less
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="relative" style={{ height: GRID_HEIGHT }}>
          {HOURS.slice(1).map((h) => {
            const at = atMinutes(days[0]!, h * 60);
            return (
              <div
                key={h}
                className="pointer-events-none absolute flex -translate-y-1/2 gap-1 pr-1 text-[10px] whitespace-nowrap text-[var(--gcal-text-muted)] sm:pr-2 sm:text-[11px]"
                style={{ top: h * DAY_VIEW_PX_PER_HOUR, left: 0, width: gutterPx }}
              >
                {second && (
                  <span className="flex-1 text-right">{hourLabel(at, timeFormat, second)}</span>
                )}
                <span className="flex-1 text-right">{hourLabel(at, timeFormat)}</span>
              </div>
            );
          })}

          <div
            ref={columnsRef}
            className="absolute inset-y-0 right-0 grid"
            style={{
              left: gutterPx,
              gridTemplateColumns: colTemplate,
              backgroundImage:
                'linear-gradient(to bottom, var(--gcal-border) 1px, transparent 1px)',
              backgroundSize: `100% ${DAY_VIEW_PX_PER_HOUR}px`,
            }}
          >
            {days.map((day, col) => (
              <div
                key={dayKey(day)}
                data-testid={`day-column-${dayKey(day)}`}
                className="relative border-l border-[var(--gcal-border)]"
                onPointerDown={(e) => begin(e, 'create')}
                onClick={(e) => {
                  if (draggedRef.current || !onCreateEvent) return;
                  const min = Math.floor(pointAt(e.clientX, e.clientY).min / 30) * 30;
                  onCreateEvent({ start: atMinutes(day, Math.min(min, DAY_MIN - 30)) });
                }}
              >
                {positionedByDay[col]!.map((p) => {
                  const ev = p.event;
                  const height = Math.max(18, (p.endMin - p.startMin) * DAY_VIEW_PX_PER_MIN - 2);
                  const width = 100 / p.colCount;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      title={`${ev.title}, ${timeText(ev)}`}
                      className={`absolute ${moving?.id === ev.id ? 'opacity-40' : ''} hover:z-10 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1a73e8]`}
                      style={{
                        top: p.startMin * DAY_VIEW_PX_PER_MIN + 1,
                        height,
                        left: `calc(${p.col * width}% + 1px)`,
                        width: `calc(${width}% - ${p.col === p.colCount - 1 ? 8 : 2}px)`,
                      }}
                      onPointerDown={(e) => begin(e, 'move', ev)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!draggedRef.current)
                          onOpenEvent(ev.id, e.currentTarget.getBoundingClientRect());
                      }}
                    >
                      {block(ev, height)}
                      {ev.canEdit && onMoveEvent && !isMobile && p.endMin < DAY_MIN && (
                        <span
                          data-testid="resize-handle"
                          aria-hidden="true"
                          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
                          onPointerDown={(e) => begin(e, 'resize', ev)}
                        />
                      )}
                    </button>
                  );
                })}

                {/* What is being dragged, where it would land. */}
                {moving &&
                  layoutOverlappingEvents(eventsForDay([moving], day), day).map((p) => {
                    const height = Math.max(18, (p.endMin - p.startMin) * DAY_VIEW_PX_PER_MIN - 2);
                    return (
                      <div
                        key="moving"
                        className="pointer-events-none absolute right-2 left-px z-20 shadow-lg"
                        style={{ top: p.startMin * DAY_VIEW_PX_PER_MIN + 1, height }}
                      >
                        {block(moving, height)}
                      </div>
                    );
                  })}
                {drag?.mode === 'create' && drag.day === col && (
                  <div
                    className="pointer-events-none absolute right-2 left-px z-20 overflow-hidden rounded-md bg-[#1a73e8] px-1.5 text-xs leading-4 text-white shadow-lg"
                    style={{
                      top: drag.from * DAY_VIEW_PX_PER_MIN + 1,
                      height: (drag.to - drag.from) * DAY_VIEW_PX_PER_MIN - 2,
                    }}
                  >
                    {formatTime(atMinutes(day, drag.from), timeFormat, true)} –{' '}
                    {formatTime(atMinutes(day, drag.to), timeFormat, true)}
                  </div>
                )}

                {isSameDay(day, now) && (
                  <div
                    data-testid="now-line"
                    className="pointer-events-none absolute inset-x-0 z-10 h-0.5 -translate-y-1/2 bg-[#ea4335]"
                    style={{
                      top: (now.getHours() * 60 + now.getMinutes()) * DAY_VIEW_PX_PER_MIN,
                    }}
                  >
                    <span className="absolute top-1/2 -left-1.5 h-3 w-3 -translate-y-1/2 rounded-full bg-[#ea4335]" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
