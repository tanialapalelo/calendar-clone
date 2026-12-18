'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { EventFullscreenForm } from '@/components/calendar/events/forms/EventFullscreenForm';
import { createEvent, GuestInput, normalizeRuleOnly } from '@/lib/api/events';
import { ApiError } from '@/lib/api/client';
import { parseIsoDateOrToday } from '@/lib/date';
import { clearEventDraft, peekEventDraft, type EventDraft } from '@/lib/events/draft';
import { useToast } from '@/components/ui/Toast';

export default function NewEventClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  // What was typed in the compact dialog before "More options". Read after
  // mount (sessionStorage does not exist on the server); `undefined` means not
  // read yet, so the form is not first shown empty and then replaced.
  const [draft, setDraft] = useState<EventDraft | null | undefined>(undefined);
  useEffect(() => {
    // One-time read of browser-only storage after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(peekEventDraft());
  }, []);

  const dateParam = searchParams?.get('date') ?? undefined;
  // A missing or invalid ?date= means today. Memoised so the form's key stays put.
  const initialDate = useMemo(() => parseIsoDateOrToday(dateParam ?? null), [dateParam]);

  // Type guard to assert the UI's guests value matches the GuestInput[] shape
  function isGuestInputArray(x: unknown): x is Array<GuestInput> {
    if (!Array.isArray(x)) return false;
    return x.every((it) => {
      if (typeof it === 'string') return true;
      if (
        it &&
        typeof it === 'object' &&
        'email' in it &&
        typeof (it as { email?: unknown }).email === 'string'
      )
        return true;
      return false;
    });
  }

  const handleCreate = async (evt: CalendarEvent) => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

    try {
      const guests = isGuestInputArray(evt.guests) ? evt.guests : undefined;

      await createEvent({
        title: evt.title,
        startAt: evt.start,
        endAt: evt.end,
        allDay: evt.allDay,
        startDate: evt.allDay ? (evt.startDate ?? undefined) : undefined,
        endDate: evt.allDay ? (evt.endDate ?? undefined) : undefined,
        description: evt.description,
        location: evt.location,
        color: evt.color,
        recurrenceRule: normalizeRuleOnly(evt.recurrence ?? null),
        timeZone: tz,
        recurrenceTimeZone: tz,
        // pass guests as either string[] or {email, permissions[]}[] to preserve permissions
        guests,
        notifications: evt.notifications,
        visibility: evt.visibility,
        busyStatus: evt.busyStatus,
        // Meeting-related fields: forward flags so backend can generate or persist meeting URL
        addMeeting: evt.addMeeting ?? undefined,
        meetingProvider: evt.meetingProvider ?? undefined,
        meetingUrl: evt.meetingUrl ?? undefined,
        meetingData: evt.meetingData ?? undefined,
      });

      // Success — go back to the calendar
      clearEventDraft();
      showToast('Event created', 'success');
      router.push('/');
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login');
        return false;
      }
      console.error('createEvent failed', err);
      showToast('Failed to create event', 'error');
      return false;
    }
  };

  if (draft === undefined) return null;

  return (
    <EventFullscreenForm
      key={initialDate.toISOString()}
      initialDate={initialDate}
      draft={draft}
      onClose={() => {
        clearEventDraft();
        router.push('/');
      }}
      // Return the promise: the form keeps Save disabled until it settles.
      onCreate={handleCreate}
    />
  );
}
