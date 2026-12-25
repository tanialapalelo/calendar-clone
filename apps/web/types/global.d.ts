type CalendarView = 'year' | 'month' | 'week' | 'day' | '4day' | 'schedule';

type CalendarEvent = {
  id: string;
  calendarId?: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  startDate?: string;
  endDate?: string;
  isTask?: boolean;
  /** Tasks only: when it was ticked off. */
  completedAt?: string | null;
  /** Set when the event came in through a booking page. */
  isAppointment?: boolean;
  /** What the signed-in person is to this event. Missing on one not saved yet. */
  access?: 'owner' | 'manager' | 'writer' | 'reader' | 'freeBusy' | 'guest';
  canEdit?: boolean;
  canInvite?: boolean;
  canSeeGuests?: boolean;
  organizer?: { email: string; name: string | null } | null;
  /** The colour picked for this event; null follows its calendar. `color` is what to draw. */
  ownColor?: string | null;
  /** Import only: the id in the file, and the dates left out of the series. */
  icalUid?: string;
  exdates?: string[];
  // guests can be an array of strings/objects OR an arbitrary metadata object
  guests?: unknown;
  location?: string;
  description?: string;
  notifications?: NotificationItem[];
  visibility?: 'public' | 'private' | 'default';
  busyStatus?: 'free' | 'busy';
  recurrence?: string | null;
  /** IANA zone the event was created in (set on events loaded from the API and on imports with a TZID). */
  timeZone?: string;
  recurringEventId?: string | null;
  originalStartAt?: string | null;
  isRecurringInstance?: boolean;
  attendees?: { email: string; name?: string | null; rsvp: string; permissions?: unknown }[];
  userRsvp?: string;
  /** Null removes the meeting an event has. */
  meetingUrl?: string | null;
  meetingProvider?: string;
  meetingData?: unknown;
  addMeeting?: boolean;
  color: string;
};

type PositionedEvent = {
  event: CalendarEvent;
  startMin: number;
  endMin: number;
  col: number;
  colCount: number;
};

type NotificationItem = {
  id: string;
  method: string; // e.g. 'notification' | 'email'
  amount: number;
  unit: 'minutes' | 'hours' | 'days' | 'weeks';
  anchor?: 'start' | 'end';
};

type RecurrenceValue = {
  rrule?: string | null;
};

type CreateKind = 'event' | 'task' | 'appointment';
