'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { EventPageShell } from '@/components/calendar/events/EventPageShell';
import { EventFullscreenForm } from '@/components/calendar/events/forms/EventFullscreenForm';
import { useChangePrompt } from '@/components/calendar/events/RecurrenceScopeModal';
import { primaryButton } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { ApiError } from '@/lib/api/client';
import {
  apiEventToCalendarEvent,
  deleteEvent,
  getEvent,
  restoreEvent,
  updateEvent,
} from '@/lib/api/events';
import { changeInput, guestsChanged, scopesFor } from '@/lib/events/change-input';
import { announceChange } from '@/lib/events/changed';
import { getInstanceId, updateTargetId } from '@/lib/events/target-id';

function Message({ children }: { children: React.ReactNode }) {
  return (
    <EventPageShell>
      <div className="mx-auto max-w-md py-16 text-center">
        <p>{children}</p>
        <Link href="/" className={`mt-4 inline-block ${primaryButton}`}>
          Back to calendar
        </Link>
      </div>
    </EventPageShell>
  );
}

export default function EditEventPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const { showToast } = useToast();
  const { ask, prompt } = useChangePrompt();

  const id = String(params?.id ?? '');
  const occ = searchParams.get('occ');
  const [ev, setEv] = useState<CalendarEvent | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let current = true;
    getEvent(occ ? `${id}@${occ}` : id)
      .then((data) => current && setEv(apiEventToCalendarEvent(data)))
      .catch((err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && err.status === 401) return router.replace('/login');
        if (!(err instanceof ApiError && err.status === 404)) console.error('getEvent failed', err);
        setLoadError(
          err instanceof ApiError && err.status === 404
            ? 'We could not find that event. It may have been deleted.'
            : 'We could not load that event. Please try again.',
        );
      });
    return () => {
      current = false;
    };
  }, [id, occ, router]);

  const failed = (err: unknown, message: string) => {
    if (err instanceof ApiError && err.status === 401) return router.replace('/login');
    // A 4xx says what is wrong with the input; that helps more than "failed".
    showToast(
      err instanceof ApiError && err.status === 400 && err.message ? String(err.message) : message,
      'error',
    );
  };

  if (loadError) return <Message>{loadError}</Message>;
  if (!ev) {
    return (
      <EventPageShell>
        <div role="status" className="flex items-center gap-3 text-sm">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0B57D0] border-t-transparent" />
          Loading event…
        </div>
      </EventPageShell>
    );
  }
  if (ev.canEdit === false) return <Message>You can see this event but not change it.</Message>;

  const save = async (next: CalendarEvent) => {
    const opts = await ask(next, 'update', {
      scopes: scopesFor(ev, next),
      guests: guestsChanged(ev, next) || undefined,
    });
    if (!opts) return;
    try {
      // An occurrence is addressed as itself for every scope (see updateTargetId).
      await updateEvent(
        updateTargetId(next, getInstanceId(next)),
        changeInput(ev, next, opts),
        opts.scope,
      );
      showToast(ev.isTask ? 'Task updated' : 'Event updated', 'success');
      announceChange();
      router.push('/');
    } catch (err) {
      failed(err, 'Failed to update event');
    }
  };

  const remove = async () => {
    const leaving = ev.access === 'guest';
    const opts = await ask(ev, 'delete', leaving ? { scopes: ['all'] } : {});
    if (!opts) return;
    const whole = !opts.scope || opts.scope === 'all';
    const target = whole ? (ev.recurringEventId ?? ev.id) : (getInstanceId(ev) ?? ev.id);
    try {
      await deleteEvent(target, opts.scope, opts.notifyGuests !== false);
    } catch (err) {
      return failed(err, 'Failed to delete event');
    }
    const undo = () =>
      restoreEvent(target).then(
        () => announceChange(),
        () => showToast('That could not be undone', 'error'),
      );
    showToast(
      leaving ? 'Removed from your calendar' : 'Moved to trash',
      'success',
      leaving || opts.scope === 'following'
        ? undefined
        : { label: 'Undo', onClick: () => void undo() },
    );
    announceChange();
    router.push('/');
  };

  return (
    <EventPageShell>
      <EventFullscreenForm
        key={ev.id}
        event={ev}
        initialDate={new Date(ev.start)}
        onClose={() => router.push('/')}
        onSave={save}
        onDelete={() => void remove()}
      />
      {prompt}
    </EventPageShell>
  );
}
