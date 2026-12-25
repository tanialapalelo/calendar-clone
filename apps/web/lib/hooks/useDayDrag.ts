'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { daysBetween } from '@/lib/events/move';

export const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');

type Drag = { event: CalendarEvent | null; from: string; over: string };

function dayAt(x: number, y: number): string | null {
  const hit = document
    .elementsFromPoint(x, y)
    .map((el) => el.closest('[data-day]'))
    .find(Boolean);
  return hit?.getAttribute('data-day') ?? null;
}

/**
 * Dragging across day cells: an event to another day, or an empty stretch to
 * create an event over several days. Cells carry data-day="yyyy-MM-dd". Mouse
 * and pen only, because on a touch screen the same gesture scrolls.
 */
export function useDayDrag(opts: {
  onMove?: (ev: CalendarEvent, days: number) => void;
  onCreate?: (first: Date, last: Date) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const current = useRef<Drag | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  /** The click that ends a drag must not also open the event. */
  const dragged = useRef(false);
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });
  useEffect(() => () => cleanup.current?.(), []);

  const begin = useCallback((e: React.PointerEvent, event: CalendarEvent | null) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    if (event && !event.canEdit) return;
    e.stopPropagation();
    const from = dayAt(e.clientX, e.clientY);
    if (!from) return;
    const { clientX, clientY } = e;
    dragged.current = false;

    const move = (m: PointerEvent) => {
      if (!current.current && Math.hypot(m.clientX - clientX, m.clientY - clientY) < 5) return;
      const over = dayAt(m.clientX, m.clientY) ?? current.current?.over ?? from;
      dragged.current = true;
      current.current = { event, from, over };
      setDrag(current.current);
    };
    const finish = () => {
      cleanup.current?.();
      cleanup.current = null;
      const d = current.current;
      current.current = null;
      setDrag(null);
      return d;
    };
    const up = () => {
      const d = finish();
      setTimeout(() => (dragged.current = false), 0);
      if (!d || d.from === d.over) return;
      const [a, b] = [parseISO(d.from), parseISO(d.over)];
      if (d.event) latest.current.onMove?.(d.event, daysBetween(a, b));
      else latest.current.onCreate?.(a < b ? a : b, a < b ? b : a);
    };
    const key = (k: KeyboardEvent) => {
      if (k.key === 'Escape') finish();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', key);
    cleanup.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', key);
    };
  }, []);

  /** True for the days the drag covers now, to tint them. */
  const isOver = (day: Date): boolean => {
    if (!drag) return false;
    const k = dayKey(day);
    if (drag.event) return k === drag.over;
    const [a, b] = drag.from < drag.over ? [drag.from, drag.over] : [drag.over, drag.from];
    return k >= a && k <= b;
  };
  return { begin, isOver, dragging: drag?.event ?? null, wasDragged: () => dragged.current };
}
