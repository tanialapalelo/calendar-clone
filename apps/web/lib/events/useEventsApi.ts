'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  apiEventToCalendarEvent,
  createEvent,
  deleteEvent,
  type GuestInput,
  listEvents,
  normalizeGuestsToStrings,
  normalizeRuleOnly,
  type RecurrenceScope,
  updateEvent,
} from '@/lib/api/events';
import { useCurrentUser } from '@/lib/auth/useCurrentUser';
import { ApiError } from '@/lib/api/client';
import { getInstanceId, updateTargetId } from '@/lib/events/target-id';
import { isTimeZone } from '@/lib/events/zoned-time';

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
  const refresh = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const data = await listEvents(range);
        setUnauthorized(false);
        setLoadFailed(false);
        const email = currentUser.status === 'authenticated' ? currentUser.user.email : undefined;
        setEvents(data.map((e) => apiEventToCalendarEvent(e, email)));
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setUnauthorized(true);
          setLoadFailed(false);
          setEvents([]);
        } else {
          console.error('[useEventsApi] listEvents failed:', err);
          setUnauthorized(false);
          // Say so: an empty grid after a failed load looks like "no events".
          setLoadFailed(true);
        }
      } finally {
        if (!opts?.silent) setLoading(false);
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

  // Helper: coerce various runtime shapes into the GuestInput[] expected by
  // the API helpers. Accepts arrays of strings, objects with `email`, or
  // returns undefined when nothing sensible can be derived.
  const coerceToGuestInputArray = (g: unknown): GuestInput[] | undefined => {
    if (!g) return undefined;
    if (!Array.isArray(g)) return undefined;
    const out: GuestInput[] = [];
    for (const it of g) {
      if (typeof it === 'string') {
        out.push(it);
        continue;
      }
      if (it && typeof it === 'object') {
        const obj = it as Record<string, unknown>;
        if (typeof obj.email === 'string') {
          const permissions = Array.isArray(obj.permissions)
            ? (obj.permissions as unknown[]).map(String)
            : undefined;
          out.push({ email: String(obj.email), permissions });
        }
      }
    }
    return out.length ? out : undefined;
  };

  const addEvent = useCallback(
    async (evt: CalendarEvent, opts?: { silent?: boolean; refresh?: boolean }) => {
      // An imported event that names its zone keeps it; otherwise the browser's.
      const tz = isTimeZone(evt.timeZone)
        ? evt.timeZone
        : Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!opts?.silent) setMutating(true);
      try {
        await createEvent({
          title: evt.title,
          startAt: evt.start,
          endAt: evt.end,
          allDay: evt.allDay,
          startDate: evt.allDay ? (evt.startDate ?? evt.start.slice(0, 10)) : undefined,
          endDate: evt.allDay ? (evt.endDate ?? evt.end.slice(0, 10)) : undefined,
          description: evt.description,
          location: evt.location,
          color: evt.color,
          calendarId: evt.calendarId,
          recurrenceRule: normalizeRuleOnly(evt.recurrence ?? null),
          timeZone: tz,
          recurrenceTimeZone: tz,
          guests: normalizeGuestsToStrings(coerceToGuestInputArray(evt.guests)) ?? undefined,
          notifications: evt.notifications,
          visibility: evt.visibility,
          busyStatus: evt.busyStatus,
          addMeeting: evt.addMeeting ?? undefined,
          meetingProvider: evt.meetingProvider ?? undefined,
          meetingUrl: evt.meetingUrl ?? undefined,
          meetingData: evt.meetingData ?? undefined,
        });
        if (opts?.refresh !== false) await refresh({ silent: true });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) setUnauthorized(true);
        throw err;
      } finally {
        if (!opts?.silent) setMutating(false);
      }
    },
    [refresh],
  );

  // Import a batch of events without flashing the skeleton on every item.
  const importEvents = useCallback(
    async (evts: CalendarEvent[]): Promise<number> => {
      setMutating(true);
      let failed = 0;
      try {
        for (const evt of evts) {
          try {
            await addEvent(evt, { silent: true, refresh: false });
          } catch {
            failed++;
          }
        }
        await refresh({ silent: true });
      } finally {
        setMutating(false);
      }
      return failed;
    },
    [addEvent, refresh],
  );

  const updateEventById = useCallback(
    async (next: CalendarEvent, scope?: RecurrenceScope) => {
      setMutating(true);
      // An occurrence is addressed as itself for every scope (see updateTargetId).
      const targetId = updateTargetId(next, getInstanceId(next));

      try {
        await updateEvent(
          targetId,
          {
            title: next.title,
            startAt: next.start,
            endAt: next.end,
            allDay: next.allDay,
            startDate: next.allDay ? (next.startDate ?? next.start.slice(0, 10)) : undefined,
            endDate: next.allDay ? (next.endDate ?? next.end.slice(0, 10)) : undefined,
            description: next.description ?? '',
            location: next.location ?? '',
            color: next.color,
            recurrenceRule: normalizeRuleOnly(next.recurrence ?? null),
            guests: normalizeGuestsToStrings(coerceToGuestInputArray(next.guests)) ?? undefined,
            notifications: next.notifications,
            visibility: next.visibility,
            busyStatus: next.busyStatus,
            addMeeting: next.addMeeting ?? undefined,
            meetingProvider: next.meetingProvider ?? undefined,
            meetingUrl: next.meetingUrl ?? undefined,
            meetingData: next.meetingData ?? undefined,
          },
          scope,
        );
        await refresh({ silent: true });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) setUnauthorized(true);
        throw err;
      } finally {
        setMutating(false);
      }
    },
    [refresh],
  );

  const removeEventById = useCallback(
    async (next: CalendarEvent | string, scope?: RecurrenceScope) => {
      setMutating(true);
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

      try {
        await deleteEvent(String(targetId), scope);
        await refresh({ silent: true });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) setUnauthorized(true);
        throw err;
      } finally {
        setMutating(false);
      }
    },
    [refresh],
  );

  return useMemo(
    () => ({
      events,
      loading,
      mutating,
      unauthorized,
      loadFailed,
      refresh,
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
      addEvent,
      importEvents,
      updateEventById,
      removeEventById,
    ],
  );
}
