'use client';

import {
  CalendarClockIcon,
  DownloadIcon,
  KeyboardIcon,
  type LucideIcon,
  PrinterIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react';
import Link from 'next/link';
import { menuItem, menuPanel, useMenu } from '@/lib/hooks/useMenu';

export function SettingsMenu(props: {
  onExportCalendar?: () => void;
  onImportCalendar?: () => void;
  onShowShortcuts?: () => void;
}) {
  const { open, setOpen, ref } = useMenu();

  const link = (href: string, label: string, Icon: LucideIcon) => (
    <Link role="menuitem" href={href} className={menuItem}>
      <Icon size={16} className="text-[var(--gcal-text-muted)]" aria-hidden="true" />
      {label}
    </Link>
  );
  const action = (label: string, Icon: LucideIcon, run: (() => void) | undefined) =>
    run && (
      <button
        type="button"
        role="menuitem"
        className={menuItem}
        onClick={() => {
          setOpen(false);
          run();
        }}
      >
        <Icon size={16} className="text-[var(--gcal-text-muted)]" aria-hidden="true" />
        {label}
      </button>
    );
  const line = <div role="separator" className="my-1.5 border-t border-[var(--gcal-border)]" />;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label="Settings menu"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Settings menu"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
      >
        <SettingsIcon size={18} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className={`${menuPanel} top-full right-0 mt-1 w-60`}>
          {link('/settings', 'Settings', SlidersHorizontalIcon)}
          {link('/booking', 'Appointment schedules', CalendarClockIcon)}
          {link('/trash', 'Trash', Trash2Icon)}
          {line}
          {action('Import', UploadIcon, props.onImportCalendar)}
          {action('Export', DownloadIcon, props.onExportCalendar)}
          {/* After the menu has closed, or it is printed too. */}
          {action('Print', PrinterIcon, () => setTimeout(() => window.print(), 100))}
          {line}
          {action('Keyboard shortcuts', KeyboardIcon, props.onShowShortcuts)}
        </div>
      )}
    </div>
  );
}
