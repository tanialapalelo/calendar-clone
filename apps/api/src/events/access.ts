import { createHash } from 'crypto';
import type { EventInstance, EventRow } from './event-select';

/** What one person may do with a calendar someone else owns. */
export const SHARE_ROLES = ['freeBusy', 'reader', 'writer', 'manager'] as const;
export type ShareRole = (typeof SHARE_ROLES)[number];

/** How a person reaches an event. A calendar role wins over being a guest. */
export type Access = 'owner' | ShareRole | 'guest';

export type Viewer = {
  id: string;
  email: string;
  isDemo: boolean;
  /** Calendars shared with this person that they have added to their list. */
  roles: Map<string, ShareRole>;
};

export const GUEST_PERMISSIONS = ['modify', 'invite', 'seeGuests'] as const;
export type GuestPermission = (typeof GUEST_PERMISSIONS)[number];
/** Google's defaults: guests may invite others and see who is coming. */
export const DEFAULT_PERMISSIONS: GuestPermission[] = ['invite', 'seeGuests'];

export function permissionsOf(value: unknown): GuestPermission[] {
  if (!Array.isArray(value)) return DEFAULT_PERMISSIONS;
  return GUEST_PERMISSIONS.filter((p) => value.includes(p));
}

type WithOwner = Pick<EventRow, 'calendarId' | 'calendar' | 'attendees'>;

export function attendeeOf(viewer: Viewer, ev: WithOwner) {
  return ev.attendees.find((a) => a.email === viewer.email);
}

/** Null when this person has nothing to do with the event. */
export function accessTo(viewer: Viewer, ev: WithOwner): Access | null {
  if (ev.calendar.ownerId === viewer.id) return 'owner';
  // And the other way round: a demo account only ever has its own events.
  if (viewer.isDemo) return null;
  const role = viewer.roles.get(ev.calendarId);
  const guest = attendeeOf(viewer, ev);
  // Demo accounts are anonymous, so a demo event never reaches a real person.
  const isGuest = !!guest && !guest.hidden && !ev.calendar.owner.isDemo;
  if (role === 'manager' || role === 'writer') return role;
  // A guest sees more than a reader would (private events, their answer).
  if (isGuest) return 'guest';
  return role ?? null;
}

export function canEditCalendar(access: Access | null): boolean {
  return access === 'owner' || access === 'manager' || access === 'writer';
}

export function canEditEvent(
  viewer: Viewer,
  ev: WithOwner,
  access: Access | null,
): boolean {
  if (canEditCalendar(access)) return true;
  return (
    access === 'guest' &&
    permissionsOf(attendeeOf(viewer, ev)?.permissions).includes('modify')
  );
}

export function canInviteTo(
  viewer: Viewer,
  ev: WithOwner,
  access: Access | null,
): boolean {
  if (canEditEvent(viewer, ev, access)) return true;
  return (
    access === 'guest' &&
    permissionsOf(attendeeOf(viewer, ev)?.permissions).includes('invite')
  );
}

/**
 * What somebody invited by a guest may do: never more than the guest who
 * invited them, and never change the event.
 */
export function permissionsToPassOn(
  viewer: Viewer,
  ev: WithOwner,
): GuestPermission[] {
  const own = permissionsOf(attendeeOf(viewer, ev)?.permissions);
  return DEFAULT_PERMISSIONS.filter((p) => own.includes(p));
}

/** What a client receives. Everything a viewer may not see is already gone. */
export type EventView = Omit<
  EventInstance,
  'calendar' | 'attendees' | 'guests' | 'bookedBy'
> & {
  access: Access;
  canEdit: boolean;
  canInvite: boolean;
  canSeeGuests: boolean;
  organizer: { email: string; name: string | null } | null;
  myRsvp: string | null;
  attendees: {
    email: string;
    name: string | null;
    rsvp: string;
    permissions: GuestPermission[];
  }[];
  guests: { email: string; permissions: GuestPermission[] }[];
};

/**
 * The event as `viewer` may see it, or null when it must not be shown at all.
 * This is the only way events leave the service.
 */
export function presentEvent(
  viewer: Viewer,
  ev: EventInstance,
): EventView | null {
  const access = accessTo(viewer, ev);
  if (!access) return null;
  // Tasks are personal, like in Google Calendar: sharing never shows them.
  if (ev.kind === 'task' && access !== 'owner') return null;

  const { calendar, attendees, guests: _raw, bookedBy: _by, ...rest } = ev;
  void _raw;
  void _by;
  const masked =
    access === 'freeBusy' ||
    (access === 'reader' && ev.visibility === 'private');
  if (masked) {
    if (ev.busyStatus === 'free') return null;
    // Written out in full, so a new column is never shown by accident. The id
    // is a stand-in: a real one tells which blocks belong to one series.
    return {
      id: `busy-${createHash('sha256').update(ev.id).digest('hex').slice(0, 24)}`,
      calendarId: ev.calendarId,
      kind: ev.kind,
      allDay: ev.allDay,
      startAt: ev.startAt,
      endAt: ev.endAt,
      startDate: ev.startDate,
      endDate: ev.endDate,
      busyStatus: ev.busyStatus,
      timeZone: null,
      recurrenceTimeZone: null,
      recurringEventId: null,
      originalStartAt: null,
      isRecurringInstance: false,
      createdAt: ev.startAt,
      updatedAt: ev.startAt,
      completedAt: null,
      sequence: 0,
      title: 'Busy',
      description: null,
      location: null,
      color: null,
      notifications: null,
      visibility: null,
      recurrenceRule: null,
      meetingProvider: null,
      meetingUrl: null,
      meetingData: null,
      icalUid: null,
      scheduleId: null,
      access: 'freeBusy',
      canEdit: false,
      canInvite: false,
      canSeeGuests: false,
      organizer: null,
      myRsvp: null,
      attendees: [],
      guests: [],
    };
  }

  const me = attendeeOf(viewer, ev);
  const canSeeGuests =
    access !== 'guest' || permissionsOf(me?.permissions).includes('seeGuests');
  const shown = attendees
    .filter((a) => canSeeGuests || a.email === viewer.email)
    .map((a) => ({
      email: a.email,
      name: a.name,
      rsvp: a.rsvp,
      permissions: permissionsOf(a.permissions),
    }));
  return {
    ...rest,
    // Reminders are the owner's own; other people have their defaults.
    notifications: access === 'owner' ? ev.notifications : null,
    // The import id and booking page only mean something to the owner.
    icalUid: access === 'owner' ? ev.icalUid : null,
    scheduleId: access === 'owner' ? ev.scheduleId : null,
    access,
    canEdit: canEditEvent(viewer, ev, access),
    canInvite: canInviteTo(viewer, ev, access),
    canSeeGuests,
    organizer: { email: calendar.owner.email, name: calendar.owner.name },
    myRsvp: me?.rsvp ?? null,
    attendees: shown,
    guests: shown.map(({ email, permissions }) => ({ email, permissions })),
  };
}
