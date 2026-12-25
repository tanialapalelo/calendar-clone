'use client';

import { useCallback, useState } from 'react';
import { Dialog, primaryButton, quietButton } from '@/components/ui/Dialog';
import type { RecurrenceScope } from '@/lib/api/events';
import type { SaveOptions } from '@/lib/events/useEventsApi';

const LABELS: Record<RecurrenceScope, string> = {
  this: 'This event',
  following: 'This and following events',
  all: 'All events',
};
const ALL: RecurrenceScope[] = ['this', 'following', 'all'];

/** Which occurrences a change is for, and whether guests hear about it. */
export function RecurrenceScopeModal(props: {
  open: boolean;
  title: string;
  /** Empty for an event that does not repeat. */
  scopes?: RecurrenceScope[];
  askNotify?: boolean;
  onCancel: () => void;
  onConfirm: (scope: RecurrenceScope, notifyGuests?: boolean) => void;
}) {
  const { open, title, scopes = ALL, askNotify, onCancel, onConfirm } = props;
  const [scope, setScope] = useState<RecurrenceScope>(scopes[0] ?? 'all');
  const [notify, setNotify] = useState(true);
  if (!open) return null;

  return (
    <Dialog
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className={quietButton} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButton}
            onClick={() => (askNotify ? onConfirm(scope, notify) : onConfirm(scope))}
          >
            OK
          </button>
        </>
      }
    >
      {scopes.length > 0 && (
        <div role="radiogroup" aria-label={title} className="space-y-1">
          {scopes.map((s) => (
            <label key={s} className="flex cursor-pointer items-center gap-3 py-1.5 text-sm">
              <input
                type="radio"
                name="rec-scope"
                className="h-4 w-4 accent-[#0B57D0]"
                checked={scope === s}
                onChange={() => setScope(s)}
              />
              {LABELS[s]}
            </label>
          ))}
        </div>
      )}
      {askNotify && (
        <label className="mt-2 flex cursor-pointer items-center gap-3 py-1.5 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[#0B57D0]"
            checked={notify}
            onChange={(e) => setNotify(e.target.checked)}
          />
          Email the guests about this
        </label>
      )}
    </Dialog>
  );
}

type Request = {
  title: string;
  scopes: RecurrenceScope[];
  askNotify: boolean;
  resolve: (choice: SaveOptions | null) => void;
};

/** True when somebody besides the organizer is on the event. */
export const hasGuests = (ev: CalendarEvent) =>
  (ev.attendees ?? []).some((a) => a.email !== ev.organizer?.email);

/**
 * Asks what a change is for, only when there is something to ask. Resolves to
 * the choice, or null when it was called off.
 */
export function useChangePrompt() {
  const [request, setRequest] = useState<Request | null>(null);
  const ask = useCallback(
    (
      ev: CalendarEvent,
      action: 'update' | 'delete',
      opts: { scopes?: RecurrenceScope[]; guests?: boolean } = {},
    ): Promise<SaveOptions | null> => {
      const scopes = ev.isRecurringInstance ? (opts.scopes ?? ALL) : [];
      // A guest who deletes only leaves the event; there is nobody to tell.
      const leaving = ev.access === 'guest' && action === 'delete';
      const askNotify = !leaving && (opts.guests ?? hasGuests(ev));
      if (scopes.length === 0 && !askNotify) return Promise.resolve({});
      const kind = ev.isTask ? 'task' : 'event';
      const what = scopes.length > 0 ? `repeating ${kind}` : kind;
      return new Promise((resolve) =>
        setRequest({
          title: `${action === 'delete' ? 'Delete' : 'Change'} ${what}`,
          scopes,
          askNotify,
          resolve,
        }),
      );
    },
    [],
  );
  const finish = (choice: SaveOptions | null) => {
    request?.resolve(choice);
    setRequest(null);
  };
  const prompt = request && (
    <RecurrenceScopeModal
      open
      title={request.title}
      scopes={request.scopes}
      askNotify={request.askNotify}
      onCancel={() => finish(null)}
      onConfirm={(scope, notifyGuests) =>
        finish({ scope: request.scopes.length > 0 ? scope : undefined, notifyGuests })
      }
    />
  );
  return { ask, prompt };
}
