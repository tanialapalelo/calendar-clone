'use client';

import {
  CalendarIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ClockIcon,
  type LucideIcon,
  PlusIcon,
} from 'lucide-react';
import { menuItem, menuPanel, useMenu } from '@/lib/hooks/useMenu';

const ITEMS: { kind: CreateKind; label: string; Icon: LucideIcon }[] = [
  { kind: 'event', label: 'Event', Icon: CalendarIcon },
  { kind: 'task', label: 'Task', Icon: CheckCircleIcon },
  { kind: 'appointment', label: 'Appointment schedule', Icon: ClockIcon },
];

export function CreateMenu(props: {
  onSelect: (kind: CreateKind) => void;
  /** Just the plus, for a closed sidebar or a phone. */
  collapsed?: boolean;
  /** Which way the menu opens. A button at the bottom of the screen needs 'up'. */
  placement?: 'down' | 'up';
}) {
  const { onSelect, collapsed = false, placement = 'down' } = props;
  const { open, setOpen, ref } = useMenu();

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        aria-label="Create"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-14 items-center rounded-2xl bg-[var(--bg-surface)] text-sm font-medium text-[var(--gcal-text)] shadow-md ring-1 ring-black/5 hover:shadow-lg dark:ring-white/10 ${
          collapsed ? 'w-14 justify-center' : 'gap-3 pr-4 pl-4'
        }`}
      >
        <PlusIcon size={24} aria-hidden="true" />
        {!collapsed && (
          <>
            <span>Create</span>
            <ChevronDownIcon size={16} aria-hidden="true" />
          </>
        )}
      </button>
      {open && (
        <div
          role="menu"
          className={`${menuPanel} w-56 ${placement === 'up' ? 'right-0 bottom-full mb-2' : 'top-full left-0 mt-1'}`}
        >
          {ITEMS.map(({ kind, label, Icon }) => (
            <button
              key={kind}
              role="menuitem"
              type="button"
              className={menuItem}
              onClick={() => {
                setOpen(false);
                onSelect(kind);
              }}
            >
              <Icon size={18} className="text-[var(--gcal-text-muted)]" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
