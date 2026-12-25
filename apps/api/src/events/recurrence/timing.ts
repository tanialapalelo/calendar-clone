import { BadRequestException } from '@nestjs/common';
import { addDays } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
import {
  dateOnlyFromInstantInTz,
  ensureEndAfterStartDateExclusive,
  naiveFromDateColumn,
  parseDateOnly,
  toLocalNaiveInTz,
} from './date-utils';

/** When an event is. For all-day events the date columns are the truth. */
export type Timing = {
  allDay: boolean;
  startAt: Date;
  endAt: Date;
  startDate: Date | null;
  endDate: Date | null; // exclusive
};

export type TimingInput = {
  allDay?: boolean;
  startAt?: string;
  endAt?: string;
  startDate?: string;
  endDate?: string;
};

const DAY_MS = 86_400_000;

function instant(value: string, field: string): Date {
  const d = new Date(value);
  if (Number.isNaN(d.getTime()))
    throw new BadRequestException(`Invalid ${field}`);
  return d;
}

function dateColumn(value: string, field: string): Date {
  const d = parseDateOnly(value);
  if (Number.isNaN(d.getTime()))
    throw new BadRequestException(`Invalid ${field}`);
  return d;
}

/** An all-day span written out in full: midnight to midnight in `tz`. */
export function allDayTiming(
  startDate: Date,
  endDate: Date,
  tz: string,
): Timing {
  return {
    allDay: true,
    startAt: fromZonedTime(naiveFromDateColumn(startDate), tz),
    endAt: fromZonedTime(naiveFromDateColumn(endDate), tz),
    startDate,
    endDate,
  };
}

/** `base` with the submitted changes applied. */
export function resolveTiming(
  base: Timing,
  input: TimingInput,
  tz: string,
): Timing {
  const allDay = input.allDay ?? base.allDay;
  const startAt =
    input.startAt !== undefined
      ? instant(input.startAt, 'startAt')
      : base.startAt;
  const endAt =
    input.endAt !== undefined ? instant(input.endAt, 'endAt') : base.endAt;
  if (endAt <= startAt)
    throw new BadRequestException('endAt must be after startAt');
  if (!allDay)
    return { allDay, startAt, endAt, startDate: null, endDate: null };

  const startDate = input.startDate
    ? dateColumn(input.startDate, 'startDate')
    : (base.startDate ?? dateOnlyFromInstantInTz(startAt, tz));
  const endDate = ensureEndAfterStartDateExclusive(
    startDate,
    input.endDate
      ? dateColumn(input.endDate, 'endDate')
      : (base.endDate ?? dateOnlyFromInstantInTz(endAt, tz)),
  );
  return allDayTiming(startDate, endDate, tz);
}

export function sameTiming(a: Timing, b: Timing): boolean {
  if (a.allDay !== b.allDay) return false;
  if (a.allDay && a.startDate && a.endDate && b.startDate && b.endDate) {
    return (
      a.startDate.getTime() === b.startDate.getTime() &&
      a.endDate.getTime() === b.endDate.getTime()
    );
  }
  return (
    a.startAt.getTime() === b.startAt.getTime() &&
    a.endAt.getTime() === b.endAt.getTime()
  );
}

/** Calendar days from `a` to `b`, each read in its own zone. Daylight saving does not matter. */
export function calendarDaysBetween(
  a: Date,
  aTz: string,
  b: Date,
  bTz: string,
): number {
  return Math.round(
    (dateOnlyFromInstantInTz(b, bTz).getTime() -
      dateOnlyFromInstantInTz(a, aTz).getTime()) /
      DAY_MS,
  );
}

/** The local date of `at`, `days` later, at the wall-clock time of `timeOf`. */
export function moveOccurrence(
  at: Date,
  days: number,
  timeOf: Timing,
  oldTz: string,
  tz: string,
): Date {
  const date = toLocalNaiveInTz(at, oldTz);
  const time = timeOf.allDay ? null : toLocalNaiveInTz(timeOf.startAt, tz);
  return fromZonedTime(
    new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate() + days,
      time?.getHours() ?? 0,
      time?.getMinutes() ?? 0,
      time?.getSeconds() ?? 0,
      0,
    ),
    tz,
  );
}

/**
 * Applies what somebody did to one occurrence to the whole series (or to the
 * rest of it): the same time of day, the same length and the same shift in
 * days, starting from `anchor`, the first occurrence being changed.
 */
export function applyToSeries(
  anchor: Timing,
  before: Timing,
  after: Timing,
  oldTz: string,
  tz: string,
): { timing: Timing; days: number } {
  const days = calendarDaysBetween(before.startAt, oldTz, after.startAt, tz);
  const startAt = moveOccurrence(anchor.startAt, days, after, oldTz, tz);
  if (after.allDay) {
    const startDate = dateOnlyFromInstantInTz(startAt, tz);
    const length = Math.max(
      1,
      Math.round(
        (after.endDate!.getTime() - after.startDate!.getTime()) / DAY_MS,
      ),
    );
    return {
      timing: allDayTiming(startDate, addDays(startDate, length), tz),
      days,
    };
  }
  return {
    timing: {
      allDay: false,
      startAt,
      endAt: new Date(
        startAt.getTime() + after.endAt.getTime() - after.startAt.getTime(),
      ),
      startDate: null,
      endDate: null,
    },
    days,
  };
}
