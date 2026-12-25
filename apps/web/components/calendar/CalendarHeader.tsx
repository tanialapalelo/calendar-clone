'use client';

import { addDays, format, startOfWeek } from 'date-fns';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, MenuIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { UserMenu } from '@/components/auth/UserMenu';
import { DatePickerPopover } from '@/components/calendar/DatePickerPopover';
import { SettingsMenu } from '@/components/ui/SettingsMenu';
import type { WeekStart } from '@/lib/month-grid';
import { useSettings } from '@/lib/settings/useSettings';
import { SearchBar } from './SearchBar';
import { ViewSwitcher } from './ViewSwitcher';

/** "December 2026", or "Dec 2026 – Jan 2027" when the days shown cross into another month. */
export function headerTitle(view: CalendarView, date: Date, weekStartsOn: WeekStart): string {
  if (view === 'year') return format(date, 'yyyy');
  if (view === 'day') return format(date, 'MMMM d, yyyy');
  if (view === 'month' || view === 'schedule') return format(date, 'MMMM yyyy');
  const first = view === 'week' ? startOfWeek(date, { weekStartsOn }) : date;
  const last = addDays(first, view === 'week' ? 6 : 3);
  if (first.getMonth() === last.getMonth()) return format(first, 'MMMM yyyy');
  const sameYear = first.getFullYear() === last.getFullYear();
  return `${format(first, sameYear ? 'MMM' : 'MMM yyyy')} – ${format(last, 'MMM yyyy')}`;
}

const iconButton =
  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]';

export function CalendarHeader(props: {
  view: CalendarView;
  date: Date;
  onToday: () => void;
  onPrev: () => void;
  onNext: () => void;
  onChangeView: (v: CalendarView) => void;
  onChangeDate: (d: Date) => void;
  onExportCalendar?: () => void;
  onImportCalendar?: () => void;
  onShowShortcuts?: () => void;
  onToggleSidebar?: () => void;
  onPickSearchResult?: (ev: CalendarEvent, rect: DOMRect) => void;
  sidebarOpen?: boolean;
}) {
  const { view, date, onPickSearchResult, sidebarOpen = true } = props;
  const { weekStart } = useSettings().settings;
  const title = headerTitle(view, date, weekStart);
  // With the sidebar closed its small calendar is gone, so the title opens one.
  const [pickerRect, setPickerRect] = useState<DOMRect | null>(null);
  const titleRef = useRef<HTMLButtonElement>(null);

  return (
    <header className="relative flex flex-wrap items-center gap-x-0.5 gap-y-1 px-1.5 py-1.5 text-[var(--gcal-text)] sm:flex-nowrap sm:gap-2 sm:px-3 sm:py-2.5">
      <button
        type="button"
        className={`no-print ${iconButton}`}
        onClick={props.onToggleSidebar}
        aria-label="Toggle sidebar"
      >
        <MenuIcon size={20} aria-hidden="true" />
      </button>
      <div
        aria-hidden="true"
        className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0B57D0] text-sm font-semibold text-white md:flex"
      >
        {format(new Date(), 'd')}
      </div>
      <span className="mr-4 hidden text-xl lg:inline">Calendar</span>

      {/* On a phone there are two rows: the title with the menus, then the controls. */}
      <span aria-hidden="true" className="order-2 basis-full sm:hidden" />
      <button
        type="button"
        className="no-print order-2 h-9 shrink-0 rounded-full border border-[var(--gcal-border)] px-3 text-sm font-medium hover:bg-[var(--gcal-bg-hover)] sm:order-none sm:px-4"
        onClick={props.onToday}
      >
        Today
      </button>
      <div className="no-print order-2 flex shrink-0 items-center sm:order-none">
        <button type="button" className={iconButton} onClick={props.onPrev} aria-label="Previous">
          <ChevronLeftIcon size={20} aria-hidden="true" />
        </button>
        <button type="button" className={iconButton} onClick={props.onNext} aria-label="Next">
          <ChevronRightIcon size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="order-1 min-w-0 flex-1 sm:order-none">
        {sidebarOpen ? (
          <h1 className="truncate px-2 py-1 text-lg sm:text-xl">{title}</h1>
        ) : (
          <button
            ref={titleRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={!!pickerRect}
            onClick={() => setPickerRect(titleRef.current?.getBoundingClientRect() ?? null)}
            className="flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-lg hover:bg-[var(--gcal-bg-hover)] sm:text-xl"
          >
            <span className="truncate">{title}</span>
            <ChevronDownIcon size={16} className="shrink-0" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="no-print contents shrink-0 items-center gap-2 sm:flex">
        {onPickSearchResult && (
          <div className="order-1 sm:order-none">
            <SearchBar onPick={onPickSearchResult} />
          </div>
        )}
        <div className="order-2 ml-auto sm:order-none sm:ml-0">
          <ViewSwitcher view={view} onChange={props.onChangeView} />
        </div>
        <div className="order-1 flex items-center gap-1 sm:order-none sm:gap-2">
          <SettingsMenu
            onExportCalendar={props.onExportCalendar}
            onImportCalendar={props.onImportCalendar}
            onShowShortcuts={props.onShowShortcuts}
          />
          <UserMenu />
        </div>
      </div>

      {!sidebarOpen && (
        <DatePickerPopover
          open={!!pickerRect}
          anchorRect={pickerRect}
          selected={date}
          onSelect={props.onChangeDate}
          onClose={() => setPickerRect(null)}
        />
      )}
    </header>
  );
}
