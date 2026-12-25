'use client';

import { useEffect } from 'react';
import { format } from 'date-fns';
import { apiFetch } from '@/lib/api/client';
import type { WeekStart } from '@/lib/month-grid';
import { createStore, readLocal, writeLocal } from '@/lib/store';

export type Settings = {
  weekStart: WeekStart;
  timeFormat: '12h' | '24h';
  defaultView: CalendarView;
  defaultDuration: number;
  showWeekends: boolean;
  showDeclined: boolean;
  showCompletedTasks: boolean;
  showWeekNumbers: boolean;
  dimPastEvents: boolean;
  secondaryTimeZone: string | null;
  defaultReminders: NotificationItem[];
  keyboardShortcuts: boolean;
  desktopNotifications: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  weekStart: 0,
  timeFormat: '12h',
  defaultView: 'month',
  defaultDuration: 60,
  showWeekends: true,
  showDeclined: true,
  showCompletedTasks: true,
  showWeekNumbers: false,
  dimPastEvents: true,
  secondaryTimeZone: null,
  defaultReminders: [{ id: 'default', method: 'notification', amount: 30, unit: 'minutes' }],
  keyboardShortcuts: true,
  desktopNotifications: false,
};

// Remembered in the browser so the grid does not jump from a Sunday to a
// Monday start on every visit while the real settings load.
const KEY = 'calclone:settings';
const store = createStore<{ settings: Settings; loaded: boolean }>({
  settings: DEFAULT_SETTINGS,
  loaded: false,
});
let started = false;

function keep(settings: Settings) {
  store.set({ settings: { ...DEFAULT_SETTINGS, ...settings }, loaded: true });
  writeLocal(KEY, settings);
}

async function load() {
  if (started) return;
  started = true;
  const remembered = readLocal<Partial<Settings> | null>(KEY, null);
  if (remembered) store.set({ settings: { ...DEFAULT_SETTINGS, ...remembered }, loaded: false });
  try {
    keep(await apiFetch<Settings>('/v1/settings'));
  } catch {
    // Signed out or offline: the defaults do, and the next page load tries again.
    started = false;
    store.set((s) => ({ ...s, loaded: true }));
  }
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const before = store.get().settings;
  keep({ ...before, ...patch });
  try {
    keep(
      await apiFetch<Settings>('/v1/settings', { method: 'PATCH', body: JSON.stringify(patch) }),
    );
  } catch (err) {
    keep(before);
    throw err;
  }
}

/** Forgets everything on sign out, so the next person starts clean. */
export function resetSettings(): void {
  started = false;
  store.set({ settings: DEFAULT_SETTINGS, loaded: false });
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing stored
  }
}

export function useSettings() {
  const state = store.use();
  useEffect(() => {
    void load();
  }, []);
  return { ...state, update: updateSettings };
}

/** "9:30am" or "09:30". Whole hours drop the minutes in the 12 hour form when asked. */
export function formatTime(d: Date, timeFormat: '12h' | '24h', short = false): string {
  if (timeFormat === '24h') return format(d, 'HH:mm');
  return format(d, short && d.getMinutes() === 0 ? 'haaa' : 'h:mmaaa');
}
