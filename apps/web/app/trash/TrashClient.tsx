'use client';

import { addDays, formatDistanceToNowStrict } from 'date-fns';
import { useCallback, useEffect, useState } from 'react';
import { Dialog, quietButton } from '@/components/ui/Dialog';
import { PageFrame } from '@/components/ui/PageFrame';
import { useToast } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/api/client';
import { type ApiEvent, apiEventToCalendarEvent, restoreEvent } from '@/lib/api/events';
import { formatWhen } from '@/lib/events/format-when';
import { useSettings } from '@/lib/settings/useSettings';

const KEPT_DAYS = 30;

export function TrashClient() {
  const { showToast } = useToast();
  const { timeFormat } = useSettings().settings;
  const [items, setItems] = useState<ApiEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  /** What the open question is about: one event, or all of them. */
  const [asking, setAsking] = useState<ApiEvent | 'all' | null>(null);

  const load = useCallback(
    () =>
      apiFetch<ApiEvent[]>('/v1/trash')
        .then((list) => {
          setItems(list);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (change: Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await change;
      showToast(done, 'success');
    } catch {
      showToast('That did not work. Please try again.', 'error');
    }
    await load();
    setBusy(false);
  };

  const deleteForGood = () => {
    const target = asking;
    setAsking(null);
    if (!target) return;
    const path = target === 'all' ? '/v1/trash' : `/v1/trash/${encodeURIComponent(target.id)}`;
    void run(apiFetch(path, { method: 'DELETE' }), 'Deleted for good');
  };

  return (
    <PageFrame
      title="Trash"
      action={
        !!items?.length && (
          <button
            type="button"
            className={quietButton}
            disabled={busy}
            onClick={() => setAsking('all')}
          >
            Empty trash
          </button>
        )
      }
    >
      <p className="text-sm text-[var(--gcal-text-muted)]">
        Events stay here for {KEPT_DAYS} days after you delete them.
      </p>
      {failed && (
        <p role="alert" className="mt-6 text-sm text-red-600 dark:text-red-400">
          The trash could not be loaded.{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      )}
      {items?.length === 0 && <p className="mt-10 text-center">The trash is empty</p>}
      <ul className="mt-4 divide-y divide-[var(--gcal-border)]">
        {items?.map((ev) => (
          <li key={ev.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <div className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
              <p className="truncate">{ev.title}</p>
              <p className="text-sm text-[var(--gcal-text-muted)]">
                {formatWhen(apiEventToCalendarEvent(ev), timeFormat)}
                {ev.recurrenceRule ? ', repeats' : ''}
              </p>
              {ev.deletedAt && (
                <p className="text-sm text-[var(--gcal-text-muted)]">
                  Deleted for good in{' '}
                  {formatDistanceToNowStrict(addDays(new Date(ev.deletedAt), KEPT_DAYS), {
                    unit: 'day',
                  })}
                </p>
              )}
            </div>
            <div className="-ml-4 flex sm:ml-0">
              <button
                type="button"
                className={quietButton}
                disabled={busy}
                onClick={() => void run(restoreEvent(ev.id), 'Restored')}
              >
                Restore
              </button>
              <button
                type="button"
                className={quietButton}
                disabled={busy}
                onClick={() => setAsking(ev)}
              >
                Delete for good
              </button>
            </div>
          </li>
        ))}
      </ul>
      {asking && (
        <Dialog
          title={asking === 'all' ? 'Empty the trash?' : `Delete “${asking.title}” for good?`}
          onClose={() => setAsking(null)}
          footer={
            <>
              <button type="button" className={quietButton} onClick={() => setAsking(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="rounded-full bg-red-700 px-5 py-2 text-sm font-medium text-white hover:bg-red-800"
                onClick={deleteForGood}
              >
                Delete for good
              </button>
            </>
          }
        >
          <p className="text-sm">This cannot be undone.</p>
        </Dialog>
      )}
    </PageFrame>
  );
}
