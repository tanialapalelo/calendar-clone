import { addDays, addMinutes, format, isValid, parseISO } from 'date-fns';
import type { CreateSlot } from '@/types/create-slot';
import { allDayFields } from './all-day';
import { atMinutes } from './move';
import { localFieldsInZone, zonedWallTimeToUtc } from './zoned-time';

/**
 * The date and time fields of a form, as typed: "yyyy-MM-ddTHH:mm" on the wall
 * clock of `timeZone`. For an all-day event `end` is on its last day.
 */
export type When = { start: string; end: string; allDay: boolean; timeZone: string };

const INPUT = "yyyy-MM-dd'T'HH:mm";
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function toInput(instant: Date, timeZone: string): string {
  const f = localFieldsInZone(instant, timeZone);
  return `${pad(f.y, 4)}-${pad(f.m + 1)}-${pad(f.d)}T${pad(f.hh)}:${pad(f.mm)}`;
}

/** The instant a form field means. Invalid while a field is half typed. */
export function toInstant(value: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return new Date(NaN);
  const [y, mo, d, hh, mm] = m.slice(1).map(Number) as [number, number, number, number, number];
  return zonedWallTimeToUtc(y, mo - 1, d, hh, mm, 0, timeZone);
}

export function whenFromSlot(slot: CreateSlot, minutes: number): When {
  const allDay = !!slot.allDay;
  const end = slot.end ?? (allDay ? slot.start : addMinutes(slot.start, minutes));
  return {
    start: format(slot.start, INPUT),
    end: format(end, INPUT),
    allDay,
    timeZone: browserZone(),
  };
}

export function whenFromEvent(ev: CalendarEvent, timeZone: string): When {
  if (ev.allDay) {
    const last = addDays(parseISO((ev.endDate ?? ev.end).slice(0, 10)), -1);
    return {
      start: `${(ev.startDate ?? ev.start).slice(0, 10)}T00:00`,
      end: `${format(last, 'yyyy-MM-dd')}T00:00`,
      allDay: true,
      timeZone,
    };
  }
  return {
    start: toInput(new Date(ev.start), timeZone),
    end: toInput(new Date(ev.end), timeZone),
    allDay: false,
    timeZone,
  };
}

/** What is wrong with the dates, in words, or null. */
export function whenError(w: When): string | null {
  if (!isValid(toInstant(w.start, 'UTC')) || !isValid(toInstant(w.end, 'UTC')))
    return 'Enter a start and an end';
  if (w.allDay)
    return w.end.slice(0, 10) < w.start.slice(0, 10)
      ? 'The last day cannot be before the first day'
      : null;
  return toInstant(w.end, w.timeZone) <= toInstant(w.start, w.timeZone)
    ? 'End must be after start'
    : null;
}

export function whenFields(w: When) {
  if (w.allDay) return { allDay: true, ...allDayFields(w.start.slice(0, 10), w.end.slice(0, 10)) };
  return {
    allDay: false,
    start: toInstant(w.start, w.timeZone).toISOString(),
    end: toInstant(w.end, w.timeZone).toISOString(),
    startDate: undefined,
    endDate: undefined,
  };
}

/** A new start takes the end along, so the event keeps its length. */
export function withStart(w: When, start: string): When {
  // Counted in UTC, where no hour is missing or happens twice.
  const [from, to, end] = [w.start, start, w.end].map((v) => toInstant(v, 'UTC').getTime()) as [
    number,
    number,
    number,
  ];
  if ([from, to, end].some(Number.isNaN) || end < from) return { ...w, start };
  return { ...w, start, end: new Date(end + to - from).toISOString().slice(0, 16) };
}

/** The same start with a fixed length: a day when all-day, else these minutes. */
export function withMinutes(w: When, minutes: number): When {
  if (w.allDay) return { ...w, end: w.start };
  const start = toInstant(w.start, 'UTC');
  if (!isValid(start)) return { ...w, end: w.start };
  return { ...w, end: addMinutes(start, minutes).toISOString().slice(0, 16) };
}

export function withAllDay(w: When, allDay: boolean, minutes: number): When {
  if (allDay) return { ...w, allDay };
  const start = parseISO(w.start);
  if (!isValid(start)) return { ...w, allDay };
  // An event that never had a time gets the morning, not midnight.
  const at = start.getHours() === 0 && start.getMinutes() === 0 ? atMinutes(start, 9 * 60) : start;
  return {
    ...w,
    allDay,
    start: format(at, INPUT),
    end: format(addMinutes(at, minutes), INPUT),
  };
}

/** The same length of event, starting at a moment picked elsewhere (Find a time). */
export function withInstant(w: When, start: Date, minutes: number): When {
  return {
    ...w,
    allDay: false,
    start: toInput(start, w.timeZone),
    end: toInput(addMinutes(start, minutes), w.timeZone),
  };
}
