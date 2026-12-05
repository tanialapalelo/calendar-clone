/**
 * Sample events for a fresh demo account, built around "now" so the demo
 * always looks alive. Pure: the caller decides where they are stored.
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
const DAY = 24 * HOUR;

function atHour(base: Date, dayOffset: number, hour: number): Date {
  const d = new Date(base.getTime() + dayOffset * DAY);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
}

export function demoEvents(now: Date): DemoEvent[] {
  const ev = (
    title: string,
    dayOffset: number,
    hour: number,
    hours: number,
    color: string,
    location?: string,
  ): DemoEvent => ({
    title,
    startAt: atHour(now, dayOffset, hour),
    endAt: new Date(atHour(now, dayOffset, hour).getTime() + hours * HOUR),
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
