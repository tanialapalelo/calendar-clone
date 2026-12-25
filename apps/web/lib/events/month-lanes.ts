import { parseISO } from 'date-fns';
import { eventsForDay } from './day';
import { isBarEventInMonth } from './month-classify';
import { buildWeekBarLayout, type WeekBarSegment } from './month-week-segments';

export type MonthItem = Omit<WeekBarSegment, 'lane'> & { lane: number; bar: boolean };

/**
 * One week of the month view: bars first, then each day's timed events in the
 * lanes left free. When a day has more than fits, its last line says how many
 * are hidden.
 */
export function layoutMonthWeek(days: Date[], events: CalendarEvent[], lines: number) {
  const { segments } = buildWeekBarLayout(days, events);
  const items: MonthItem[] = segments.map((s) => ({ ...s, bar: true }));

  days.forEach((day, col) => {
    const taken = new Set(
      segments.filter((s) => col >= s.startCol && col < s.endColExclusive).map((s) => s.lane),
    );
    let lane = 0;
    eventsForDay(events, day)
      .filter((ev) => !isBarEventInMonth(ev))
      .sort((a, b) => parseISO(a.start).getTime() - parseISO(b.start).getTime())
      .forEach((event) => {
        while (taken.has(lane)) lane++;
        items.push({
          event,
          lane,
          bar: false,
          startCol: col,
          endColExclusive: col + 1,
          continuesFromPrevWeek: false,
          continuesToNextWeek: false,
        });
        lane++;
      });
  });

  const on = (i: MonthItem, col: number) => col >= i.startCol && col < i.endColExclusive;
  const overflows = days.map((_, col) => items.some((i) => on(i, col) && i.lane >= lines));
  const fits = (i: MonthItem) =>
    i.lane < lines - 1 ||
    (i.lane < lines && !overflows.slice(i.startCol, i.endColExclusive).some(Boolean));
  const visible = items.filter(fits);
  const hidden = days.map((_, col) => items.filter((i) => on(i, col) && !fits(i)).length);
  return { visible, hidden };
}
