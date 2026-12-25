import { Prisma } from '@prisma/client';

/** Single source of truth for the Event columns we return to clients. */
export const EVENT_SELECT = {
  id: true,
  calendarId: true,
  title: true,
  description: true,
  location: true,
  allDay: true,
  startAt: true,
  endAt: true,
  startDate: true,
  endDate: true,
  timeZone: true,
  color: true,
  recurrenceRule: true,
  recurrenceTimeZone: true,
  guests: true,
  notifications: true,
  visibility: true,
  busyStatus: true,
  // meeting fields
  meetingProvider: true,
  meetingUrl: true,
  meetingData: true,
  createdAt: true,
  updatedAt: true,
  kind: true,
  completedAt: true,
  icalUid: true,
  sequence: true,
  scheduleId: true,
  bookedBy: true,
  attendees: {
    select: {
      email: true,
      name: true,
      rsvp: true,
      permissions: true,
      hidden: true,
    },
    orderBy: { createdAt: 'asc' },
  },
  // Needed to decide who may see what; never sent to a client as it is.
  calendar: {
    select: {
      ownerId: true,
      owner: { select: { email: true, name: true, isDemo: true } },
    },
  },
} satisfies Prisma.EventSelect;

export type EventRow = Prisma.EventGetPayload<{ select: typeof EVENT_SELECT }>;

export const EXCEPTION_SELECT = {
  eventId: true,
  originalStartAt: true,
  cancelled: true,
  title: true,
  description: true,
  location: true,
  allDay: true,
  startAt: true,
  endAt: true,
  startDate: true,
  endDate: true,
  color: true,
  timeZone: true,
  guests: true,
  notifications: true,
  visibility: true,
  busyStatus: true,
  // meeting override support
  meetingProvider: true,
  meetingUrl: true,
  meetingData: true,
  completedAt: true,
} satisfies Prisma.EventRecurrenceExceptionSelect;

export type ExceptionRow = Prisma.EventRecurrenceExceptionGetPayload<{
  select: typeof EXCEPTION_SELECT;
}>;

/** A materialized event occurrence (a single event OR one occurrence of a series). */
export type EventInstance = EventRow & {
  recurringEventId: string | null;
  originalStartAt: string | null; // ISO UTC
  isRecurringInstance: boolean;
};
