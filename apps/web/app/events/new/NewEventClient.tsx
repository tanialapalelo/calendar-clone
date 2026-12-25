'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { EventFullscreenForm } from '@/components/calendar/events/forms/EventFullscreenForm';
import { useToast } from '@/components/ui/Toast';
import { ApiError } from '@/lib/api/client';
import { createEvent, toEventInput } from '@/lib/api/events';
import { parseIsoDateOrToday } from '@/lib/date';
import { announceChange } from '@/lib/events/changed';
import { clearEventDraft, type EventDraft, peekEventDraft } from '@/lib/events/draft';
import { useSettings } from '@/lib/settings/useSettings';

export default function NewEventClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();
  const { loaded } = useSettings();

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

  const handleCreate = async (evt: CalendarEvent) => {
    try {
      await createEvent({
        ...toEventInput(evt),
        kind: evt.isTask ? 'task' : 'event',
        timeZone: evt.timeZone,
        recurrenceTimeZone: evt.timeZone,
      });
      clearEventDraft();
      showToast(evt.isTask ? 'Task created' : 'Event created', 'success');
      announceChange();
      router.push('/');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return router.replace('/login');
      showToast(
        err instanceof ApiError && err.status === 400 && err.message
          ? String(err.message)
          : 'Failed to create event',
        'error',
      );
    }
  };

  // The length and reminders of a new event come from the settings.
  if (draft === undefined || !loaded) return null;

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
