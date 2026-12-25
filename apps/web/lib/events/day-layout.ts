import { dayInterval, eventInterval } from '@/lib/events/interval';

export function clamp(n: number, minN: number, maxN: number) {
  return Math.max(minN, Math.min(maxN, n));
}

export function eventMinutesWithinDay(e: CalendarEvent, day: Date) {
  const { start: dayStart, end: dayEnd } = dayInterval(day);
  const { start: evStart, end: evEnd } = eventInterval(e);

  // Read off the clock, not counted from midnight: on the day the clocks change
  // a 9:00 event is 8 or 10 hours after midnight but still belongs at 9:00.
  const clock = (d: Date) => d.getHours() * 60 + d.getMinutes();
  const startMin = evStart <= dayStart ? 0 : evStart >= dayEnd ? 24 * 60 : clock(evStart);
  let endMin = evEnd >= dayEnd ? 24 * 60 : evEnd <= dayStart ? 0 : clock(evEnd);
  // In the hour that happens twice, an event can end "before" it starts.
  if (evEnd > evStart && evEnd > dayStart && evStart < dayEnd && endMin <= startMin)
    endMin = Math.min(24 * 60, startMin + 15);

  return { startMin, endMin };
}
