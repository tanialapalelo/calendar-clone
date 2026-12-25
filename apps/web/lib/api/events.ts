import { apiFetch } from './client';

// ---------------------------------------------------------------------------
// API response shape from the backend
// ---------------------------------------------------------------------------
export type ApiEvent = {
  id: string;
  calendarId: string;
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  startDate?: string | null;
  endDate?: string | null;
  startAt: string;
  endAt: string;
  timeZone: string | null;
  color: string | null;
  recurrenceRule: string | null;
  recurrenceTimeZone: string | null;
  // guests may be a plain list of emails OR an object holding invitation metadata
  guests: string[] | Record<string, unknown> | null;
  attendees?: { email: string; name?: string | null; rsvp: string; permissions?: unknown }[] | null;
  notifications: NotificationItem[] | null;
  visibility: 'public' | 'private' | 'default' | null;
  busyStatus: 'free' | 'busy' | null;
  // meeting fields (optional)
  meetingProvider?: string | null;
  meetingUrl?: string | null;
  meetingData?: unknown;
  recurringEventId: string | null;
  originalStartAt: string | null;
  isRecurringInstance: boolean;
  createdAt: string;
  updatedAt: string;
  kind?: 'event' | 'task';
  completedAt?: string | null;
  scheduleId?: string | null;
  access?: CalendarEvent['access'];
  canEdit?: boolean;
  canInvite?: boolean;
  canSeeGuests?: boolean;
  organizer?: { email: string; name: string | null } | null;
  myRsvp?: string | null;
  deletedAt?: string;
};

export type RecurrenceScope = 'this' | 'following' | 'all';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toDateOnly(value?: string | null): string | undefined {
  if (!value) return undefined;
  return value.includes('T') ? value.slice(0, 10) : value;
}

/** Strips the leading "RRULE:" prefix if present. */
export function normalizeRuleOnly(rule: string | null | undefined): string | null {
  if (!rule) return null;
  const trimmed = rule.trim();
  if (!trimmed) return null;
  return trimmed.toUpperCase().startsWith('RRULE:') ? trimmed.slice('RRULE:'.length) : trimmed;
}

/** Maps the raw API event shape to the UI CalendarEvent type. */
export function apiEventToCalendarEvent(ev: ApiEvent, currentUserEmail?: string): CalendarEvent {
  const userRsvp =
    ev.myRsvp ?? (ev.attendees ?? []).find((a) => a.email === currentUserEmail)?.rsvp;

  return {
    id: ev.id,
    calendarId: ev.calendarId,
    title: ev.title,
    start: ev.startAt,
    end: ev.endAt,
    startDate: toDateOnly(ev.startDate),
    endDate: toDateOnly(ev.endDate),
    allDay: ev.allDay,
    description: ev.description ?? undefined,
    location: ev.location ?? undefined,
    recurrence: ev.recurrenceRule ?? null,
    timeZone: ev.recurrenceTimeZone ?? ev.timeZone ?? undefined,
    color: ev.color ?? '#0B57D0',
    ownColor: ev.color,
    isTask: ev.kind === 'task',
    completedAt: ev.completedAt ?? null,
    isAppointment: !!ev.scheduleId,
    access: ev.access,
    canEdit: ev.canEdit,
    canInvite: ev.canInvite,
    canSeeGuests: ev.canSeeGuests,
    organizer: ev.organizer,
    recurringEventId: ev.recurringEventId ?? undefined,
    originalStartAt: ev.originalStartAt ?? undefined,
    isRecurringInstance: ev.isRecurringInstance,
    guests: ev.guests ?? ev.attendees?.map((a) => a.email) ?? undefined,
    attendees: ev.attendees ?? undefined,
    userRsvp,
    meetingUrl: ev.meetingUrl ?? undefined,
    meetingProvider: ev.meetingProvider ?? undefined,
    notifications: ev.notifications ?? undefined,
    visibility: ev.visibility ?? 'default',
    busyStatus: ev.busyStatus ?? 'busy',
  };
}

/**
 * Guest input accepted by create/update APIs in the web client — either a simple
 * email string or an object with email + optional permissions.
 */
export type GuestInput = string | { email: string; permissions?: string[] };

/** Normalize guest inputs to an array of email strings suitable for the API.
 * Returns undefined when there are no guests. Filters out falsy/malformed entries.
 */
export function normalizeGuestsToStrings(guests?: Array<GuestInput> | null): string[] | undefined {
  if (!guests || guests.length === 0) return undefined;
  const out = guests
    .map((g) => (typeof g === 'string' ? g : g?.email))
    .filter((e): e is string => typeof e === 'string' && e.trim().length > 0)
    .map((e) => e.trim());
  return out.length ? out : undefined;
}

// ---------------------------------------------------------------------------
// API calls — all throw ApiError on failure
// ---------------------------------------------------------------------------

export function listEvents(params: { from: Date; to: Date }) {
  const qs = new URLSearchParams({
    from: params.from.toISOString(),
    to: params.to.toISOString(),
  });
  return apiFetch<ApiEvent[]>(`/v1/events?${qs.toString()}`);
}

export function getEvent(id: string) {
  return apiFetch<ApiEvent>(`/v1/events/${encodeURIComponent(id)}`);
}

export type EventInput = {
  title: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  startDate?: string;
  endDate?: string;
  description?: string;
  location?: string;
  /** Null follows the calendar's colour. */
  color?: string | null;
  calendarId?: string;
  recurrenceRule?: string | null;
  timeZone?: string;
  recurrenceTimeZone?: string;
  guests?: GuestInput[];
  notifications?: NotificationItem[];
  visibility?: 'public' | 'private' | 'default';
  busyStatus?: 'free' | 'busy';
  /** Asks the server for a new meeting link. */
  addMeeting?: boolean;
  /** Replaces a link there already is with the new one. */
  regenerateMeeting?: boolean;
  meetingProvider?: string;
  /** Null removes the meeting. */
  meetingUrl?: string | null;
  meetingData?: unknown;
  kind?: 'event' | 'task';
  completed?: boolean;
  /** False saves without sending guests an email. */
  notifyGuests?: boolean;
};

/** The guests as the API takes them. An empty list is kept: it means "nobody". */
export function guestsForApi(guests: unknown): GuestInput[] | undefined {
  if (!Array.isArray(guests)) return undefined;
  return guests.flatMap((g: unknown): GuestInput[] => {
    if (typeof g === 'string') return g.trim() ? [g.trim()] : [];
    if (!g || typeof g !== 'object') return [];
    const { email, permissions } = g as { email?: unknown; permissions?: unknown };
    if (typeof email !== 'string' || !email.trim()) return [];
    return [
      Array.isArray(permissions)
        ? { email: email.trim(), permissions: permissions.map(String) }
        : { email: email.trim() },
    ];
  });
}

/** What both saving and creating send for an event. One place, so no field gets lost in one of them. */
export function toEventInput(evt: CalendarEvent): EventInput {
  return {
    title: evt.title,
    startAt: evt.start,
    endAt: evt.end,
    allDay: evt.allDay,
    startDate: evt.allDay ? (evt.startDate ?? evt.start.slice(0, 10)) : undefined,
    endDate: evt.allDay ? (evt.endDate ?? evt.end.slice(0, 10)) : undefined,
    description: evt.description ?? '',
    location: evt.location ?? '',
    color: evt.ownColor === undefined ? evt.color : evt.ownColor,
    calendarId: evt.calendarId || undefined,
    recurrenceRule: normalizeRuleOnly(evt.recurrence ?? null),
    guests: guestsForApi(evt.guests),
    notifications: evt.notifications,
    visibility: evt.visibility,
    busyStatus: evt.busyStatus,
    addMeeting: evt.addMeeting ?? undefined,
    meetingProvider: evt.meetingProvider ?? undefined,
    meetingUrl: evt.meetingUrl,
    meetingData: evt.meetingData ?? undefined,
  };
}

export function createEvent(input: EventInput) {
  return apiFetch<ApiEvent>('/v1/events', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

const eventPath = (id: string, suffix = '') => `/v1/events/${encodeURIComponent(id)}${suffix}`;

export function updateEvent(id: string, input: Partial<EventInput>, scope?: RecurrenceScope) {
  const qs = scope ? `?scope=${encodeURIComponent(scope)}` : '';
  return apiFetch<ApiEvent>(eventPath(id, qs), {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteEvent(id: string, scope?: RecurrenceScope, notifyGuests = true) {
  const params = new URLSearchParams();
  if (scope) params.set('scope', scope);
  if (!notifyGuests) params.set('notify', 'false');
  const qs = params.size ? `?${params.toString()}` : '';
  return apiFetch<void>(eventPath(id, qs), { method: 'DELETE' });
}

/** Undo a delete: an event in the trash, or one occurrence of a series. */
export function restoreEvent(id: string) {
  return apiFetch<ApiEvent>(eventPath(id, '/restore'), { method: 'POST' });
}

export function rsvpToEvent(id: string, rsvp: 'accepted' | 'declined' | 'tentative') {
  return apiFetch<ApiEvent>(eventPath(id, '/rsvp'), {
    method: 'POST',
    body: JSON.stringify({ rsvp }),
  });
}

export function nextOccurrence(id: string) {
  return apiFetch<ApiEvent>(eventPath(id, '/next'));
}

export type ImportTally = { created: number; skipped: number; failed: number };

export function importEventsBatch(events: unknown[]) {
  return apiFetch<ImportTally>('/v1/events/import', {
    method: 'POST',
    body: JSON.stringify({ events }),
  });
}

export type FreeBusy = {
  email: string;
  /** False when this person has not shared a calendar with you. */
  known: boolean;
  busy: { start: string; end: string }[];
};

export function freeBusy(emails: string[], from: Date, to: Date, excludeEventId?: string) {
  return apiFetch<FreeBusy[]>('/v1/freebusy', {
    method: 'POST',
    body: JSON.stringify({
      emails,
      from: from.toISOString(),
      to: to.toISOString(),
      excludeEventId,
    }),
  });
}
