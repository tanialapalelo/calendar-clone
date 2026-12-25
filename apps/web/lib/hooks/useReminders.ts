'use client';

import { parseISO } from 'date-fns';
import { useEffect, useRef } from 'react';
import { listEvents } from '@/lib/api/events';
import { CHANGED_EVENT } from '@/lib/events/changed';
import { readLocal, writeLocal } from '@/lib/store';

const MINUTES = { minutes: 1, hours: 60, days: 1440, weeks: 10_080 };
const LOAD_EVERY_MS = 5 * 60_000;
const LOOK_EVERY_MS = 15_000;
/** Reminders go up to four weeks ahead. */
const AHEAD_MS = 29 * 86_400_000;
const SHOWN_KEY = 'calclone:shown-reminders';

export type DueReminder = { id: string; title: string; start: Date; allDay: boolean; at: number };

type Remindable = {
  id: string;
  title: string;
  allDay: boolean;
  startAt: string;
  endAt: string;
  startDate?: string | null;
  notifications: NotificationItem[] | null;
  completedAt?: string | null;
  myRsvp?: string | null;
};

/** Every browser notification of these events that is still worth showing. */
export function remindersOf(events: Remindable[]): DueReminder[] {
  return events.flatMap((ev) => {
    if (ev.completedAt || ev.myRsvp === 'declined') return [];
    // An all-day event starts at midnight where the person is.
    const start = ev.allDay
      ? parseISO((ev.startDate ?? ev.startAt).slice(0, 10))
      : new Date(ev.startAt);
    return (ev.notifications ?? [])
      .filter((n) => n.method !== 'email' && n.method !== 'none')
      .map((n) => {
        const from = n.anchor === 'end' && !ev.allDay ? new Date(ev.endAt) : start;
        return {
          id: `${ev.id}|${from.getTime()}|${n.amount}${n.unit}`,
          title: ev.title,
          start,
          allDay: ev.allDay,
          at: from.getTime() - n.amount * MINUTES[n.unit] * 60_000,
        };
      });
  });
}

/** Due by now and not older than the event's start plus a minute of slack. */
export function dueReminders(all: DueReminder[], shown: Record<string, number>, now: number) {
  return all.filter(
    (r) => r.at <= now && !shown[r.id] && Math.max(r.at, r.start.getTime()) > now - 90_000,
  );
}

/** Calls `onDue` once for each reminder while the calendar is open in a tab. */
export function useReminders(enabled: boolean, onDue: (r: DueReminder) => void) {
  const callback = useRef(onDue);
  useEffect(() => {
    callback.current = onDue;
  });

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    let reminders: DueReminder[] = [];

    const look = () => {
      const now = Date.now();
      // Read each time: another tab may have shown it already.
      const shown = readLocal<Record<string, number>>(SHOWN_KEY, {});
      const due = dueReminders(reminders, shown, now);
      if (due.length === 0) return;
      const kept = Object.entries(shown).filter(([, until]) => until > now);
      writeLocal(
        SHOWN_KEY,
        Object.fromEntries([
          ...kept,
          ...due.map((r) => [r.id, Math.max(r.start.getTime(), now) + 86_400_000]),
        ]),
      );
      due.forEach((r) => callback.current(r));
    };
    const load = async () => {
      try {
        const now = Date.now();
        const events = await listEvents({ from: new Date(now), to: new Date(now + AHEAD_MS) });
        if (!current) return;
        reminders = remindersOf(events);
        look();
      } catch {
        // Offline or signed out. The next round tries again.
      }
    };

    void load();
    const loading = setInterval(() => void load(), LOAD_EVERY_MS);
    const looking = setInterval(look, LOOK_EVERY_MS);
    const changed = () => void load();
    window.addEventListener(CHANGED_EVENT, changed);
    return () => {
      current = false;
      clearInterval(loading);
      clearInterval(looking);
      window.removeEventListener(CHANGED_EVENT, changed);
    };
  }, [enabled]);
}
