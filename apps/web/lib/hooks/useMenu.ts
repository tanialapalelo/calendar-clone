'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * A dropdown menu: closes on Escape or a press outside, moves with the arrow
 * keys, and gives the focus back to its button. Put `ref` around both the
 * button and the menu.
 */
export function useMenu<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);

  useEffect(() => {
    if (!open) return;
    const items = () =>
      Array.from(
        ref.current?.querySelectorAll<HTMLElement>('[role="menu"] :is(button, a):not(:disabled)') ??
          [],
      );
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        ref.current?.querySelector('button')?.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? at + 1 : at < 0 ? -1 : at - 1;
      all.at(next % all.length)?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return { open, setOpen, ref };
}

export const menuPanel =
  'absolute z-50 overflow-hidden rounded-xl border border-[var(--gcal-border)] bg-[var(--bg-surface)] py-1.5 text-[var(--gcal-text)] shadow-xl';
export const menuItem =
  'flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-[var(--gcal-bg-hover)] focus-visible:bg-[var(--gcal-bg-hover)] focus-visible:outline-none';
