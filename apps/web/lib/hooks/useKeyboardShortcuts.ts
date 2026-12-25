'use client';

import { useEffect } from 'react';

type ShortcutHandlers = {
  onToday: () => void;
  onPrev: () => void;
  onNext: () => void;
  onChangeView: (v: CalendarView) => void;
  onNewEvent: () => void;
  onSearch?: () => void;
  onHelp?: () => void;
  /** Undoes the last change that can be undone. */
  onUndo?: () => void;
  onSettings?: () => void;
  enabled?: boolean;
};

/** What the help dialog lists. */
export const SHORTCUTS: [keys: string, what: string][] = [
  ['c', 'Create an event'],
  ['t', 'Go to today'],
  ['j or n', 'Next period'],
  ['k or p', 'Previous period'],
  ['d', 'Day view'],
  ['w', 'Week view'],
  ['m', 'Month view'],
  ['x', '4 day view'],
  ['a', 'Schedule view'],
  ['y', 'Year view'],
  ['/', 'Search'],
  ['z', 'Undo the last change'],
  ['s', 'Settings'],
  ['?', 'Show this list'],
];

/**
 * Global keyboard shortcuts matching Google Calendar:
 *   t        → Today
 *   d        → Day view
 *   w        → Week view
 *   m        → Month view
 *   y        → Year view
 *   p / k    → Previous period
 *   n / j    → Next period
 *   c        → Create new event
 *   (the full list is SHORTCUTS)
 */
export function useKeyboardShortcuts(handlers: ShortcutHandlers) {
  const { onToday, onPrev, onNext, onChangeView, onNewEvent } = handlers;
  const { onSearch, onHelp, onUndo, onSettings, enabled = true } = handlers;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // Skip if focus is inside an input / textarea / select / contenteditable
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      ) {
        return;
      }

      // Skip while a modal dialog is open: its own keys come first, and the
      // calendar behind it must not change under the person typing in it.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      // Skip modifier key combos (ctrl/cmd/alt shortcuts are reserved by browser/OS)
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      switch (e.key) {
        case 't':
          e.preventDefault();
          onToday();
          break;
        case 'd':
          e.preventDefault();
          onChangeView('day');
          break;
        case 'w':
          e.preventDefault();
          onChangeView('week');
          break;
        case 'm':
          e.preventDefault();
          onChangeView('month');
          break;
        case 'y':
          e.preventDefault();
          onChangeView('year');
          break;
        case 'p':
        case 'k':
        case 'ArrowLeft':
          e.preventDefault();
          onPrev();
          break;
        case 'n':
        case 'j':
        case 'ArrowRight':
          e.preventDefault();
          onNext();
          break;
        case 'c':
          e.preventDefault();
          onNewEvent();
          break;
        case 'x':
          e.preventDefault();
          onChangeView('4day');
          break;
        case 'a':
          e.preventDefault();
          onChangeView('schedule');
          break;
        case '/':
          e.preventDefault();
          onSearch?.();
          break;
        case '?':
          e.preventDefault();
          onHelp?.();
          break;
        case 'z':
          e.preventDefault();
          onUndo?.();
          break;
        case 's':
          e.preventDefault();
          onSettings?.();
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    onToday,
    onPrev,
    onNext,
    onChangeView,
    onNewEvent,
    onSearch,
    onHelp,
    onUndo,
    onSettings,
    enabled,
  ]);
}
