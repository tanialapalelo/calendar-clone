import { fromZonedTime } from 'date-fns-tz';
import { toLocalNaiveInTz } from '../events/recurrence/date-utils';

/**
 * Sample events for a fresh demo account, built around "now" so the demo
 * always looks alive. Pure: the caller decides where they are stored.
 * Times are wall-clock times in `timeZone` (the visitor's own zone).
 */
export type DemoEvent = {
  title: string;
  startAt: Date;
  endAt: Date;
  location?: string;
  color: string;
  allDay?: boolean;
};

const HOUR = 3_600_000;

/**
 * `hour` o'clock, `dayOffset` days from today, as a wall-clock time in `tz`.
 * Today is the visitor's local date, and the hour is local too: a standup at
 * "09:00 UTC" would show up at 4 pm in Jakarta and 1 am in Los Angeles.
 */
function atHour(now: Date, dayOffset: number, hour: number, tz: string): Date {
  const today = toLocalNaiveInTz(now, tz);
  return fromZonedTime(
    new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + dayOffset,
      hour,
      0,
      0,
      0,
    ),
    tz,
  );
}

export function demoEvents(now: Date, timeZone = 'UTC'): DemoEvent[] {
  const ev = (
    title: string,
    dayOffset: number,
    hour: number,
    hours: number,
    color: string,
    location?: string,
  ): DemoEvent => ({
    title,
    startAt: atHour(now, dayOffset, hour, timeZone),
    endAt: new Date(
      atHour(now, dayOffset, hour, timeZone).getTime() + hours * HOUR,
    ),
    color,
    ...(location ? { location } : {}),
  });

  return [
    ev('Team standup', 0, 9, 0.5, '#0B57D0', 'Meeting room 2'),
    ev('Lunch with Sam', 1, 12, 1, '#188038'),
    ev('Dentist', 2, 15, 1, '#D93025', 'Main Street Clinic'),
    ev('Project review', 3, 10, 1.5, '#0B57D0'),
    ev('Yoga class', 4, 18, 1, '#E37400'),
    ev('Plan the week', 7, 9, 1, '#039BE5'),
  ];
}
