'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  apiEventToCalendarEvent,
  createEvent,
  deleteEvent,
  importEventsBatch,
  type ImportTally,
  listEvents,
  type RecurrenceScope,
  toEventInput,
  updateEvent,
} from '@/lib/api/events';
import { useCurrentUser } from '@/lib/auth/useCurrentUser';
import { ApiError } from '@/lib/api/client';
import { getInstanceId, updateTargetId } from '@/lib/events/target-id';
import { isTimeZone } from '@/lib/events/zoned-time';
import { changeInput } from '@/lib/events/change-input';
import { CHANGED_EVENT } from '@/lib/events/changed';
import { importBatches } from '@/lib/events/import-batches';

/** How often a calendar left open looks for changes made elsewhere. */
const REFRESH_EVERY_MS = 2 * 60_000;

export type SaveOptions = { scope?: RecurrenceScope; notifyGuests?: boolean };

// ---------------------------------------------------------------------------
// Helpers for recurring event ID resolution
// ---------------------------------------------------------------------------

/** Extract master event ID from a virtual instance ID like "masterId@isoDate". */
function getMasterIdFromInstanceId(id: string): string | null {
  const at = id.indexOf('@');
  if (at <= 0) return null;
  const iso = id.slice(at + 1);
  if (Number.isNaN(new Date(iso).getTime())) return null;
  return id.slice(0, at);
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useEventsApi(range: { from: Date; to: Date }) {
  const currentUser = useCurrentUser();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  // silent=true skips the skeleton (used after CRUD so the grid doesn't flash)
  // Answers can arrive out of order; only the newest request may be shown.
  const latest = useRef(0);
  const refresh = useCallback(
    async (opts?: { silent?: boolean; quiet?: boolean }) => {
      const request = ++latest.current;
      if (!opts?.silent) setLoading(true);
      try {
        const data = await listEvents(range);
        if (request !== latest.current) return;
        setUnauthorized(false);
        setLoadFailed(false);
        const email = currentUser.status === 'authenticated' ? currentUser.user.email : undefined;
        setEvents(data.map((e) => apiEventToCalendarEvent(e, email)));
      } catch (err) {
        if (request !== latest.current) return;
        if (err instanceof ApiError && err.status === 401) {
          setUnauthorized(true);
          setLoadFailed(false);
          setEvents([]);
        } else if (!opts?.quiet) {
          console.error('[useEventsApi] listEvents failed:', err);
          setUnauthorized(false);
          // Say so: an empty grid after a failed load looks like "no events".
          setLoadFailed(true);
        }
      } finally {
        if (request === latest.current) setLoading(false);
      }
    },
    [range, currentUser],
  );

  useEffect(() => {
    // Fetch on mount and whenever the visible range changes. refresh() raises
    // the loading flag synchronously so the skeleton shows while the new range
    // loads; that is the intended behaviour, not a cascading render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  // Changes made on another device, or by someone sharing the calendar.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible') void refresh({ silent: true, quiet: true });
    };
    const timer = setInterval(look, REFRESH_EVERY_MS);
    document.addEventListener('visibilitychange', look);
    window.addEventListener(CHANGED_EVENT, look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener(CHANGED_EVENT, look);
    };
  }, [refresh]);

  // An undo can run long after it was made, when another period is on screen.
  const refreshNow = useRef(refresh);
  useEffect(() => {
    refreshNow.current = refresh;
  }, [refresh]);

  /** Runs a change, then shows the result. A failed one puts the old state back. */
  const mutate = useCallback(async <T>(change: () => Promise<T>): Promise<T> => {
    setMutating(true);
    try {
      return await change();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setUnauthorized(true);
      throw err;
    } finally {
      await refreshNow.current({ silent: true });
      setMutating(false);
    }
  }, []);

  const addEvent = useCallback(
    (evt: CalendarEvent, opts?: { notifyGuests?: boolean }) =>
      mutate(() => {
        // An event that names its zone keeps it; otherwise the browser's.
        const tz = isTimeZone(evt.timeZone)
          ? evt.timeZone
          : Intl.DateTimeFormat().resolvedOptions().timeZone;
        return createEvent({
          ...toEventInput(evt),
          kind: evt.isTask ? 'task' : 'event',
          timeZone: tz,
          recurrenceTimeZone: tz,
          notifyGuests: opts?.notifyGuests,
        });
      }),
    [mutate],
  );

  /** Adds the events of an .ics file, a batch at a time. */
  const importEvents = useCallback(
    (evts: CalendarEvent[], calendarId?: string): Promise<ImportTally> =>
      mutate(async () => {
        const total: ImportTally = { created: 0, skipped: 0, failed: 0 };
        for (const batch of importBatches(evts, calendarId)) {
          try {
            const tally = await importEventsBatch(batch);
            total.created += tally.created;
            total.skipped += tally.skipped;
            total.failed += tally.failed;
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) throw err;
            total.failed += batch.length;
          }
        }
        return total;
      }),
    [mutate],
  );

  const updateEventById = useCallback(
    (next: CalendarEvent, opts: SaveOptions = {}) => {
      // Show it where it was dropped right away instead of after the round trip.
      setEvents((prev) => prev.map((e) => (e.id === next.id ? next : e)));
      return mutate(() =>
        updateEvent(
          // An occurrence is addressed as itself for every scope (see updateTargetId).
          updateTargetId(next, getInstanceId(next)),
          changeInput(null, next, opts),
          opts.scope,
        ),
      );
    },
    [mutate],
  );

  const removeEventById = useCallback(
    (next: CalendarEvent | string, opts: SaveOptions = {}) => {
      const { scope } = opts;
      const isInstance =
        typeof next !== 'string' && !!next.isRecurringInstance && !!next.recurringEventId;

      const masterId =
        typeof next === 'string'
          ? next
          : (next.recurringEventId ?? getMasterIdFromInstanceId(next.id) ?? next.id);

      const instanceId = typeof next === 'string' ? next : (getInstanceId(next) ?? next.id);

      const targetId =
        typeof next === 'string'
          ? next
          : isInstance && scope && scope !== 'all'
            ? instanceId
            : isInstance
              ? masterId
              : next.id;

      return mutate(() => deleteEvent(String(targetId), scope, opts.notifyGuests !== false));
    },
    [mutate],
  );

  return useMemo(
    () => ({
      events,
      loading,
      mutating,
      unauthorized,
      loadFailed,
      refresh,
      mutate,
      addEvent,
      importEvents,
      updateEvent: updateEventById,
      removeEvent: removeEventById,
    }),
    [
      events,
      loading,
      mutating,
      unauthorized,
      loadFailed,
      refresh,
      mutate,
      addEvent,
      importEvents,
      updateEventById,
      removeEventById,
    ],
  );
}
