'use client';

import { useEffect, useState } from 'react';

import { DaySkeleton, MonthSkeleton, WeekSkeleton } from '@/components/calendar/Skeletons';
import { stepDate } from '@/lib/hooks/useCalendarNavigation';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import type { CreateSlot } from '@/types/create-slot';
import { CalendarHeader } from './CalendarHeader';
import { CreateMenu } from './CreateMenu';
import { Sidebar } from './Sidebar';
import { DayView } from './views/DayView';
import { MonthView } from './views/MonthView';
import { ScheduleView } from './views/ScheduleView';
import { WeekView } from './views/WeekView';
import { YearView } from './views/YearView';

const SKELETONS: Partial<Record<CalendarView, () => React.ReactNode>> = {
  month: MonthSkeleton,
  week: WeekSkeleton,
  '4day': WeekSkeleton,
  day: DaySkeleton,
};

export function CalendarShell(props: {
  view: CalendarView;
  date: Date;
  events: CalendarEvent[];
  loading?: boolean;
  onNavigate: (next: { view?: CalendarView; date?: Date }) => void;
  /** Null means no particular time was picked. */
  onCreateEvent: (slot: CreateSlot | null, kind?: CreateKind) => void;
  onMoveEvent?: (next: CalendarEvent) => void;
  onOpenEvent: (id: string, rect: DOMRect) => void;
  onPickSearchResult: (ev: CalendarEvent, rect: DOMRect) => void;
  onOpenDayPopover: (d: Date, rect: DOMRect) => void;
  onExportCalendar?: () => void;
  onImportCalendar?: () => void;
  onShowShortcuts?: () => void;
}) {
  const {
    view,
    date,
    events,
    loading = false,
    onNavigate,
    onCreateEvent,
    onOpenDayPopover,
  } = props;

  const isMobile = useIsMobile();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // On a phone the sidebar is a drawer over the calendar. It starts closed:
  // opening on every load dims the calendar until the backdrop is tapped.
  useEffect(() => {
    // Follows the viewport (which is only known after mount) into the closed state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isMobile) setSidebarOpen(false);
  }, [isMobile]);

  // Escape closes the phone drawer, but not from under a dialog opened from it.
  useEffect(() => {
    if (!isMobile || !sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[data-dialog]')) setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobile, sidebarOpen]);

  const create = (kind: CreateKind) => {
    if (isMobile) setSidebarOpen(false);
    onCreateEvent(null, kind);
  };
  const sidebarNode = (
    <Sidebar
      selectedDate={date}
      onPickDate={(d) => {
        onNavigate({ date: d });
        if (isMobile) setSidebarOpen(false);
      }}
      onCreate={create}
    />
  );

  const viewProps = {
    date,
    events,
    onOpenEvent: props.onOpenEvent,
    onCreateEvent: (slot: CreateSlot) => onCreateEvent(slot),
    onMoveEvent: props.onMoveEvent,
    onSelectDate: (d: Date) => onNavigate({ date: d, view: 'day' }),
  };
  const Skeleton = SKELETONS[view];

  return (
    <div className="flex h-dvh flex-col print:h-auto">
      <CalendarHeader
        view={view}
        date={date}
        onToday={() => onNavigate({ date: new Date() })}
        onPrev={() => onNavigate({ date: stepDate(view, date, -1) })}
        onNext={() => onNavigate({ date: stepDate(view, date, 1) })}
        onChangeView={(v) => onNavigate({ view: v })}
        onChangeDate={(d) => onNavigate({ date: d })}
        onExportCalendar={props.onExportCalendar}
        onImportCalendar={props.onImportCalendar}
        onShowShortcuts={props.onShowShortcuts}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onPickSearchResult={props.onPickSearchResult}
        sidebarOpen={sidebarOpen}
      />

      <div className="relative flex min-h-0 flex-1">
        {/* Collapsed, the sidebar stays mounted so it keeps its place. */}
        <aside
          aria-hidden={!sidebarOpen}
          // Collapsed means out of the tab order too, not just out of sight.
          inert={!sidebarOpen}
          className={[
            // Phones use the drawer below instead of this inline sidebar.
            'no-print hidden shrink-0 overflow-hidden transition-[width] duration-200 ease-in-out sm:block',
            sidebarOpen ? 'w-60' : 'w-0',
          ].join(' ')}
        >
          <div className="h-full w-60">{sidebarNode}</div>
        </aside>

        {/* A narrow rail beside the calendar, so the button never covers the grid. */}
        {!sidebarOpen && (
          <div className="no-print hidden shrink-0 p-3 sm:block">
            <CreateMenu collapsed onSelect={create} />
          </div>
        )}

        {/* On a phone: bottom right, where it covers the least. */}
        {!sidebarOpen && (
          <div className="no-print fixed right-4 bottom-4 z-30 sm:hidden">
            <CreateMenu collapsed placement="up" onSelect={create} />
          </div>
        )}

        <aside
          aria-hidden={!sidebarOpen}
          inert={!sidebarOpen}
          className={[
            'no-print fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-[var(--bg-app)] shadow-xl transition-transform duration-200 ease-in-out sm:hidden',
            sidebarOpen ? 'translate-x-0' : '-translate-x-full',
          ].join(' ')}
        >
          {sidebarNode}
        </aside>
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-40 bg-black/30 sm:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        <main className="min-w-0 flex-1 overflow-auto p-1 sm:pr-3 sm:pb-3">
          {loading ? (
            Skeleton ? (
              <Skeleton />
            ) : (
              <div role="status" aria-label="Loading" className="flex justify-center py-20">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#0B57D0] border-t-transparent" />
              </div>
            )
          ) : (
            <>
              {view === 'year' && (
                <YearView
                  date={date}
                  events={events}
                  onPickMonth={(d) => onNavigate({ date: d, view: 'month' })}
                  onOpenDayPopover={onOpenDayPopover}
                />
              )}
              {view === 'month' && <MonthView {...viewProps} onOpenDayPopover={onOpenDayPopover} />}
              {view === 'week' && <WeekView {...viewProps} />}
              {view === 'day' && <DayView {...viewProps} />}
              {view === '4day' && <DayView {...viewProps} count={4} />}
              {view === 'schedule' && <ScheduleView {...viewProps} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
