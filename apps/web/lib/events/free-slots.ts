import { addDays, addMinutes, startOfDay } from 'date-fns';
import { atMinutes } from './move';

export type Busy = { start: string; end: string };

/** Office hours, which is when a suggestion makes sense. */
const FROM = 9 * 60;
const TO = 18 * 60;

export const overlaps = (busy: Busy[], start: Date, end: Date) =>
  busy.some((b) => new Date(b.start) < end && new Date(b.end) > start);

/** The next times nobody is busy: weekdays, 9 to 18, one or two a day. */
export function suggestTimes(busy: Busy[], from: Date, minutes: number, days = 7, max = 4): Date[] {
  const out: Date[] = [];
  for (let d = 0; d < days && out.length < max; d++) {
    const day = addDays(startOfDay(from), d);
    if (day.getDay() === 0 || day.getDay() === 6) continue;
    let onDay = 0;
    for (let m = FROM; m + minutes <= TO && onDay < 2 && out.length < max; m += 30) {
      const start = atMinutes(day, m);
      if (start < from || overlaps(busy, start, addMinutes(start, minutes))) continue;
      out.push(start);
      onDay++;
      m += Math.max(minutes, 90);
    }
  }
  return out;
}
