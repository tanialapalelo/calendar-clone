'use client';

import { ChevronDownIcon } from 'lucide-react';
import { useEffect } from 'react';
import { viewOptions } from '@/constants';
import { menuItem, menuPanel, useMenu } from '@/lib/hooks/useMenu';

/** The same letters as the shortcuts of the page (see SHORTCUTS). */
const LETTERS: Record<CalendarView, string> = {
  day: 'd',
  week: 'w',
  month: 'm',
  year: 'y',
  schedule: 'a',
  '4day': 'x',
};

export function ViewSwitcher(props: { view: CalendarView; onChange: (v: CalendarView) => void }) {
  const { view, onChange } = props;
  const { open, setOpen, ref } = useMenu();
  const active = viewOptions.find((o) => o.value === view)?.label ?? 'Month';

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const picked = viewOptions.find((o) => LETTERS[o.value as CalendarView] === e.key);
      if (!picked) return;
      onChange(picked.value as CalendarView);
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onChange, setOpen]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`View: ${active}`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 items-center gap-1 rounded-full border border-[var(--gcal-border)] px-3 text-sm font-medium hover:bg-[var(--gcal-bg-hover)]"
      >
        <span>{active}</span>
        <ChevronDownIcon size={16} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className={`${menuPanel} top-full right-0 mt-1 w-44`}>
          {viewOptions.map((o) => (
            <button
              key={o.value}
              role="menuitemradio"
              aria-checked={view === o.value}
              type="button"
              onClick={() => {
                setOpen(false);
                onChange(o.value as CalendarView);
              }}
              className={`${menuItem} justify-between ${view === o.value ? 'font-medium text-[#0B57D0] dark:text-blue-300' : ''}`}
            >
              <span>{o.label}</span>
              <kbd className="font-mono text-xs text-[var(--gcal-text-muted)]">
                {LETTERS[o.value as CalendarView].toUpperCase()}
              </kbd>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
