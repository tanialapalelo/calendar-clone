import { addDays, format, isSameDay, parseISO } from 'date-fns';
import { formatTime } from '@/lib/settings/useSettings';

/** When an event is, in words: "Tuesday, December 22 · 9:00am – 10:00am". */
export function formatWhen(
  ev: Pick<CalendarEvent, 'start' | 'end' | 'startDate' | 'endDate' | 'allDay'>,
  timeFormat: '12h' | '24h',
  now: Date = new Date(),
): string {
  const day = (d: Date) =>
    format(d, d.getFullYear() === now.getFullYear() ? 'EEEE, MMMM d' : 'EEEE, MMMM d, yyyy');
  if (ev.allDay) {
    const first = parseISO((ev.startDate ?? ev.start).slice(0, 10));
    const last = addDays(parseISO((ev.endDate ?? ev.end).slice(0, 10)), -1);
    return last <= first ? day(first) : `${day(first)} – ${day(last)}`;
  }
  const [start, end] = [new Date(ev.start), new Date(ev.end)];
  const from = formatTime(start, timeFormat);
  const to = formatTime(end, timeFormat);
  return isSameDay(start, end)
    ? `${day(start)} · ${from} – ${to}`
    : `${day(start)}, ${from} – ${day(end)}, ${to}`;
}

/** "30 minutes before", "1 day before by email". */
export function describeReminder(n: NotificationItem): string {
  const unit = n.amount === 1 ? n.unit.slice(0, -1) : n.unit;
  const anchor = n.anchor === 'end' ? 'the end' : 'the start';
  const when = n.amount === 0 ? `At ${anchor}` : `${n.amount} ${unit} before`;
  return n.method === 'email' ? `${when} by email` : when;
}
