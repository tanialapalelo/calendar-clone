'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { ApiError } from '@/lib/api/client';
import { reconcileVisibility } from './visibility';

export type ApiCalendar = {
  id: string;
  name: string;
  color: string | null;
};

export const CALENDAR_COLORS = [
  '#039BE5',
  '#0B57D0',
  '#4CAF50',
  '#FFB300',
  '#F44336',
  '#9C27B0',
  '#FF7043',
  '#607D8B',
];

export function getCalendarColor(cal: ApiCalendar, index: number): string {
  return cal.color ?? CALENDAR_COLORS[index % CALENDAR_COLORS.length]!;
}

export function useCalendarsApi() {
  const [calendars, setCalendars] = useState<ApiCalendar[]>([]);
  const [visibility, setVisibility] = useState<{ visible: Set<string>; known: Set<string> }>({
    visible: new Set(),
    known: new Set(),
  });
  const [loading, setLoading] = useState(true);
  // True once the list has been fetched at least once. Until then "nothing is
  // visible" only means nothing has loaded, so callers must not filter by it.
  const [loaded, setLoaded] = useState(false);
  const visibleCalendarIds = visibility.visible;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<ApiCalendar[]>('/v1/calendars');
      setCalendars(data);
      // New calendars start visible; the user's choices survive a re-fetch.
      setVisibility((prev) =>
        reconcileVisibility(
          prev.visible,
          prev.known,
          data.map((c) => c.id),
        ),
      );
      setLoaded(true);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) {
        console.error('[useCalendarsApi] fetch failed:', err);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetch on mount. refresh() raises the loading flag first on purpose.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const toggleCalendar = useCallback((id: string) => {
    setVisibility((prev) => {
      const visible = new Set(prev.visible);
      if (visible.has(id)) visible.delete(id);
      else visible.add(id);
      return { ...prev, visible };
    });
  }, []);

  const createCalendar = useCallback(
    async (name: string, color?: string) => {
      await apiFetch<ApiCalendar>('/v1/calendars', {
        method: 'POST',
        body: JSON.stringify({ name, color }),
      });
      await refresh();
    },
    [refresh],
  );

  const updateCalendar = useCallback(
    async (id: string, updates: { name?: string; color?: string }) => {
      await apiFetch<ApiCalendar>(`/v1/calendars/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      await refresh();
    },
    [refresh],
  );

  const deleteCalendar = useCallback(
    async (id: string) => {
      await apiFetch<void>(`/v1/calendars/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await refresh();
    },
    [refresh],
  );

  return useMemo(
    () => ({
      calendars,
      visibleCalendarIds,
      loaded,
      loading,
      refresh,
      toggleCalendar,
      createCalendar,
      updateCalendar,
      deleteCalendar,
    }),
    [
      calendars,
      visibleCalendarIds,
      loaded,
      loading,
      refresh,
      toggleCalendar,
      createCalendar,
      updateCalendar,
      deleteCalendar,
    ],
  );
}
