import {
  type EventInput,
  guestsForApi,
  normalizeRuleOnly,
  type RecurrenceScope,
  toEventInput,
} from '@/lib/api/events';

type Options = { scope?: RecurrenceScope; notifyGuests?: boolean };

const guestList = (guests: unknown) =>
  (guestsForApi(guests) ?? [])
    .map((g) =>
      typeof g === 'string' ? g : `${g.email} ${[...(g.permissions ?? [])].sort().join()}`,
    )
    .sort()
    .join('\n');

export function guestsChanged(before: CalendarEvent, next: CalendarEvent): boolean {
  const attendees = (before.attendees ?? []).filter((a) => a.email !== before.organizer?.email);
  return next.guests !== undefined && guestList(next.guests) !== guestList(attendees);
}

/** Which occurrences a change can be for. Some things belong to the series as a whole. */
export function scopesFor(before: CalendarEvent, next: CalendarEvent): RecurrenceScope[] {
  if ((next.calendarId ?? before.calendarId) !== before.calendarId) return ['all'];
  const ruleChanged =
    normalizeRuleOnly(next.recurrence) !== normalizeRuleOnly(before.recurrence) ||
    (next.timeZone ?? before.timeZone) !== before.timeZone;
  if (ruleChanged || guestsChanged(before, next)) return ['following', 'all'];
  return ['this', 'following', 'all'];
}

/** What is sent to save a change. `before` is missing for a drag, which keeps the zone. */
export function changeInput(
  before: CalendarEvent | null,
  next: CalendarEvent,
  opts: Options,
): Partial<EventInput> {
  const input: Partial<EventInput> = { ...toEventInput(next), notifyGuests: opts.notifyGuests };
  // Only asked for when there is no meeting from the server yet, so a link that
  // is there was typed by hand and gives way.
  if (input.addMeeting) input.regenerateMeeting = true;
  // One occurrence has the series' guests; sending them back is an error the
  // moment they differ, so they are left out.
  if (opts.scope === 'this') delete input.guests;
  if (next.isTask && (!next.recurringEventId || opts.scope === 'this'))
    input.completed = !!next.completedAt;
  if (before && next.timeZone && next.timeZone !== before.timeZone) {
    input.timeZone = next.timeZone;
    input.recurrenceTimeZone = next.timeZone;
  }
  return input;
}
