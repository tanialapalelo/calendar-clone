/** Hours per weekday, 0 = Sunday, on the clock of the page's time zone. */
export type Availability = Record<string, { start: string; end: string }[]>;

export type BookingPage = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  location: string | null;
  durationMin: number;
  bufferMin: number;
  minNoticeMin: number;
  maxDaysAhead: number;
  timeZone: string;
  availability: Availability;
  active: boolean;
  calendarId: string | null;
};

export const WEEKDAYS = [
  { day: 1, name: 'Monday' },
  { day: 2, name: 'Tuesday' },
  { day: 3, name: 'Wednesday' },
  { day: 4, name: 'Thursday' },
  { day: 5, name: 'Friday' },
  { day: 6, name: 'Saturday' },
  { day: 0, name: 'Sunday' },
];

export const DEFAULT_AVAILABILITY: Availability = Object.fromEntries(
  [1, 2, 3, 4, 5].map((day) => [day, [{ start: '09:00', end: '17:00' }]]),
);

const minutesOf = (time: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** What is wrong with the weekly hours, in words, or null. */
export function hoursError(hours: Availability, durationMin: number): string | null {
  let any = false;
  for (const { day, name } of WEEKDAYS) {
    let last = -1;
    for (const r of [...(hours[day] ?? [])].sort((a, b) => a.start.localeCompare(b.start))) {
      const [start, end] = [minutesOf(r.start), minutesOf(r.end)];
      if (Number.isNaN(start) || Number.isNaN(end)) return `Enter the hours on ${name}`;
      if (end <= start) return `The hours on ${name} end before they start`;
      if (start < last) return `The hours on ${name} overlap`;
      if (end - start < durationMin) return `The hours on ${name} are shorter than one appointment`;
      last = end;
      any = true;
    }
  }
  return any ? null : 'Add hours on at least one day';
}
