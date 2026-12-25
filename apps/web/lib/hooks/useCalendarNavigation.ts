'use client';

import { useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { addDays, addMonths, addWeeks, addYears, startOfDay, startOfWeek } from 'date-fns';

import { formatIsoDate, parseIsoDateOrToday } from '@/lib/date';
import { generateMonthGrid, type WeekStart } from '@/lib/month-grid';
import { useSettings } from '@/lib/settings/useSettings';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const VIEWS: CalendarView[] = ['year', 'month', 'week', 'day', '4day', 'schedule'];

export function parseView(
  value: string | null | undefined,
  fallback: CalendarView = 'month',
): CalendarView {
  return VIEWS.find((v) => v === value) ?? fallback;
}

/** The same view one step on (or back). Every "next" and "previous" goes through here. */
export function stepDate(view: CalendarView, date: Date, step: 1 | -1): Date {
  if (view === 'year') return addYears(date, step);
  if (view === 'month' || view === 'schedule') return addMonths(date, step);
  if (view === 'week') return addWeeks(date, step);
  return addDays(date, view === '4day' ? step * 4 : step);
}

/**
 * Computes the API date range for the current view.
 * The backend requires a bounded window so we calculate exactly what's visible.
 */
export function computeRange(
  view: CalendarView,
  date: Date,
  weekStartsOn: WeekStart = 0,
): { from: Date; to: Date } {
  if (view === 'day') {
    const from = startOfDay(date);
    return { from, to: addDays(from, 1) };
  }
  if (view === 'week') {
    const from = startOfWeek(date, { weekStartsOn });
    return { from, to: addDays(from, 7) };
  }
  if (view === '4day') {
    const from = startOfDay(date);
    return { from, to: addDays(from, 4) };
  }
  if (view === 'schedule') {
    const from = startOfDay(date);
    return { from, to: addMonths(from, 1) };
  }
  if (view === 'year') {
    // Jan 1 00:00:00 → Dec 31 23:59:59.999 of the same year.
    // A leap year is exactly 366 days — matches the backend MAX_WINDOW_DAYS cap.
    const from = new Date(date.getFullYear(), 0, 1);
    const to = new Date(date.getFullYear(), 11, 31, 23, 59, 59, 999);
    return { from, to };
  }
  // month: use the full 42-cell grid so partial weeks at edges are included
  const cells = generateMonthGrid(date, undefined, weekStartsOn);
  return {
    from: startOfDay(cells[0].date),
    to: addDays(startOfDay(cells[cells.length - 1].date), 1),
  };
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Manages calendar view + date state via URL search params.
 * This keeps the calendar deep-linkable and the browser back button working.
 */
export function useCalendarNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const { settings } = useSettings();
  const { weekStart, defaultView } = settings;
  const view = parseView(searchParams.get('view'), defaultView);
  const date = useMemo(() => parseIsoDateOrToday(searchParams.get('date')), [searchParams]);
  const range = useMemo(() => computeRange(view, date, weekStart), [view, date, weekStart]);

  const navigate = (next: { view?: CalendarView; date?: Date }) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next.view) params.set('view', next.view);
    if (next.date) params.set('date', formatIsoDate(next.date));
    // push, so the browser's Back button returns to the previous period.
    router.push(`${pathname}?${params.toString()}`);
  };

  return { view, date, range, navigate };
}
