import { addDays, addMinutes, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { allDayFields } from './all-day';

const plusDays = (date: string, days: number) =>
  format(addDays(parseISO(`${date.slice(0, 10)}T00:00:00`), days), 'yyyy-MM-dd');

/** The same event some days later (or earlier), at the same time of day. */
export function moveByDays(ev: CalendarEvent, days: number): CalendarEvent {
  if (ev.allDay) {
    const first = plusDays(ev.startDate ?? ev.start, days);
    const last = plusDays(ev.endDate ?? ev.end, days - 1);
    return { ...ev, ...allDayFields(first, last) };
  }
  return {
    ...ev,
    start: addDays(parseISO(ev.start), days).toISOString(),
    end: addDays(parseISO(ev.end), days).toISOString(),
  };
}

/** The same event starting at another moment, equally long. */
export function moveTo(ev: CalendarEvent, start: Date): CalendarEvent {
  const minutes = (parseISO(ev.end).getTime() - parseISO(ev.start).getTime()) / 60_000;
  return { ...ev, start: start.toISOString(), end: addMinutes(start, minutes).toISOString() };
}

/** A clock time on a day. Not "minutes after midnight", which is off when the clocks change. */
export function atMinutes(day: Date, minutes: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);
}

export const daysBetween = (from: Date, to: Date) => differenceInCalendarDays(to, from);
