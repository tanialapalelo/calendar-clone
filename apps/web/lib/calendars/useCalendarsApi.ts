'use client';

import { useEffect, useMemo } from 'react';
import { createStore, readLocal, writeLocal } from '@/lib/store';
import { ApiError, apiFetch } from '@/lib/api/client';
import { announceChange } from '@/lib/events/changed';
import { reconcileVisibility } from './visibility';

export type ApiCalendar = {
  id: string;
  name: string;
  color: string | null;
  /** What the signed-in person may do with it. Missing means it is their own. */
  access?: 'owner' | 'manager' | 'writer' | 'reader' | 'freeBusy';
  /** Set on calendars somebody else shared. */
  owner?: { email: string; name: string | null } | null;
};

export type CalendarOffer = ApiCalendar & { owner: { email: string; name: string | null } };

export const isOwn = (c: ApiCalendar) => !c.access || c.access === 'owner';
/** Calendars events can be added to. */
export const isWritable = (c: ApiCalendar) =>
  isOwn(c) || c.access === 'writer' || c.access === 'manager';

/** What calendars without a colour of their own get, in turn. */
export const CALENDAR_COLORS = ['#039BE5', '#0B8043', '#8E24AA', '#F4511E', '#3F51B5', '#616161'];

export function getCalendarColor(cal: ApiCalendar, index: number): string {
  return cal.color ?? CALENDAR_COLORS[index % CALENDAR_COLORS.length]!;
}

type State = {
  calendars: ApiCalendar[];
  offers: CalendarOffer[];
  visible: Set<string>;
  known: Set<string>;
  loading: boolean;
  /**
   * True once the list has been fetched at least once. Until then "nothing is
   * visible" only means nothing has loaded, so callers must not filter by it.
   */
  loaded: boolean;
};

const EMPTY: State = {
  calendars: [],
  offers: [],
  visible: new Set(),
  known: new Set(),
  loading: true,
  loaded: false,
};
const HIDDEN_KEY = 'calclone:hidden-calendars';
const store = createStore<State>(EMPTY);
let started = false;

async function refresh(): Promise<void> {
  store.set((s) => ({ ...s, loading: true }));
  try {
    const calendars = await apiFetch<ApiCalendar[]>('/v1/calendars');
    store.set((s) => {
      const ids = calendars.map((c) => c.id);
      // The first time, what was hidden on the last visit counts as known.
      const hidden = s.loaded ? [] : readLocal<string[]>(HIDDEN_KEY, []);
      // New calendars start visible; the user's choices survive a re-fetch.
      const next = reconcileVisibility(s.visible, new Set([...s.known, ...hidden]), ids);
      return { ...s, calendars, ...next, loaded: true, loading: false };
    });
  } catch (err) {
    started = false;
    if (!(err instanceof ApiError && err.status === 401)) {
      console.error('[useCalendarsApi] fetch failed:', err);
    }
    store.set((s) => ({ ...s, loading: false }));
  }
}

/** Calendars other people offered. Not having them is no reason to show an error. */
async function refreshOffers(): Promise<void> {
  try {
    const offers = await apiFetch<CalendarOffer[]>('/v1/calendars/offers');
    if (Array.isArray(offers)) store.set((s) => ({ ...s, offers }));
  } catch {
    // Shown next time.
  }
}

function setVisible(change: (visible: Set<string>) => Set<string>) {
  store.set((s) => {
    const visible = change(new Set(s.visible));
    writeLocal(
      HIDDEN_KEY,
      s.calendars.map((c) => c.id).filter((id) => !visible.has(id)),
    );
    return { ...s, visible };
  });
}

const path = (id: string) => `/v1/calendars/${encodeURIComponent(id)}`;

/** Calendars that come or go take their events along: `announceChange` reloads those. */
const actions = {
  refresh,
  toggleCalendar(id: string) {
    setVisible((v) => {
      if (!v.delete(id)) v.add(id);
      return v;
    });
  },
  /** "Display this only". */
  showOnly(id: string) {
    setVisible(() => new Set([id]));
  },
  async createCalendar(name: string, color?: string) {
    await apiFetch<ApiCalendar>('/v1/calendars', {
      method: 'POST',
      body: JSON.stringify({ name, color }),
    });
    await refresh();
  },
  async updateCalendar(id: string, updates: { name?: string; color?: string }) {
    await apiFetch<ApiCalendar>(path(id), { method: 'PATCH', body: JSON.stringify(updates) });
    await refresh();
  },
  async deleteCalendar(id: string) {
    await apiFetch<void>(path(id), { method: 'DELETE' });
    await refresh();
    announceChange();
  },
  async acceptOffer(id: string) {
    await apiFetch<void>(`/v1/calendars/offers/${encodeURIComponent(id)}`, { method: 'POST' });
    await Promise.all([refresh(), refreshOffers()]);
    announceChange();
  },
  /** Declines an offer, or takes a shared calendar off the list. */
  async leaveCalendar(id: string) {
    await apiFetch<void>(`/v1/calendars/offers/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await Promise.all([refresh(), refreshOffers()]);
    announceChange();
  },
};

/** Forgets the list on sign out, so the next person does not see it. */
export function resetCalendars(): void {
  started = false;
  store.set(EMPTY);
}

export function useCalendarsApi() {
  const state = store.use();
  useEffect(() => {
    if (started) return;
    started = true;
    void refresh();
    void refreshOffers();
  }, []);
  return useMemo(
    () => ({
      calendars: state.calendars,
      offers: state.offers,
      visibleCalendarIds: state.visible,
      loaded: state.loaded,
      loading: state.loading,
      ...actions,
    }),
    [state],
  );
}
