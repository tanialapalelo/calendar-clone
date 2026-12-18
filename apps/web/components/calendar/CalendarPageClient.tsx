'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { addDays, addMonths, addWeeks, addYears } from 'date-fns';

import { CalendarShell } from '@/components/calendar/CalendarShell';
import { CreateEventModal } from '@/components/calendar/events/CreateEventModal';
import { DayEventsPopover } from '@/components/calendar/events/DayEventsPopover';
import { EventPopover } from '@/components/calendar/events/EventPopover';

import { exportEventsToICS, parseICS } from '@/lib/events/ical';
import { collectEventsForExport } from '@/lib/events/export';
import { getEvent, listEvents } from '@/lib/api/events';
import { useEventsApi } from '@/lib/events/useEventsApi';
import { useCalendarsApi } from '@/lib/calendars/useCalendarsApi';
import { useCalendarNavigation } from '@/lib/hooks/useCalendarNavigation';
import { usePopoverState } from '@/lib/hooks/usePopoverState';
import { useToast } from '@/components/ui/Toast';
import { useKeyboardShortcuts } from '@/lib/hooks/useKeyboardShortcuts';
import { useSlowConnection } from '@/lib/hooks/useSlowConnection';

// ---------------------------------------------------------------------------
// CalendarPageClient
//
// Responsibilities (only these — everything else is in hooks):
//   1. Compose the three domain hooks
//   2. Handle the create-event modal open/close
//   3. Handle export / import
//   4. Render the shell + modals
// ---------------------------------------------------------------------------

export default function CalendarPageClient() {
  const router = useRouter();
  const { showToast } = useToast();

  // ── URL-driven navigation (view + date + API range) ────────────────────────
  const { view, date, range, navigate } = useCalendarNavigation();

  // ── Calendars data + visibility ────────────────────────────────────────────
  const {
    calendars,
    visibleCalendarIds,
    loaded: calendarsLoaded,
    toggleCalendar,
    createCalendar,
    updateCalendar,
    deleteCalendar,
  } = useCalendarsApi();

  // ── Events data + CRUD ─────────────────────────────────────────────────────
  const {
    events,
    addEvent,
    importEvents,
    updateEvent,
    removeEvent,
    unauthorized,
    loadFailed,
    refresh: refreshEvents,
    loading,
    mutating,
  } = useEventsApi(range);

  // True after 6 s of initial loading: a slow connection or a restarting server.
  const isApiSlow = useSlowConnection(loading);

  // ── Filter events by visible calendars ─────────────────────────────────────
  const isCalendarVisible = useCallback(
    (ev: CalendarEvent) =>
      !calendarsLoaded || !ev.calendarId || visibleCalendarIds.has(ev.calendarId),
    [calendarsLoaded, visibleCalendarIds],
  );
  const visibleEvents = useMemo(() => {
    // Until the calendars have loaded nothing is "visible" yet; show everything
    // rather than an empty grid. After that an empty set means all are hidden.
    return events.filter(isCalendarVisible);
  }, [events, isCalendarVisible]);

  // ── Popover state ──────────────────────────────────────────────────────────
  const {
    eventPopoverOpen,
    eventPopoverRect,
    activeEvent,
    openEventPopover,
    closeEventPopover,
    eventPopoverKey,
    dayPopoverOpen,
    dayPopoverDate,
    dayPopoverRect,
    dayPopoverEvents,
    openDayPopover,
    closeDayPopover,
  } = usePopoverState(visibleEvents);

  // A search result can be anywhere in time. If it is on screen, open it; if
  // not, go to its day, where it can be opened.
  const handlePickSearchResult = (ev: CalendarEvent, rect: DOMRect) => {
    const loaded = events.some((e) => e.id === ev.id || e.recurringEventId === ev.id);
    if (loaded) openEventPopover(ev.id, rect);
    else navigate({ date: new Date(ev.start) });
  };

  // ── Create modal ───────────────────────────────────────────────────────────
  const [createOpen, setCreateOpen] = useState(false);
  const [createDate, setCreateDate] = useState<Date | null>(null);
  const [createKind, setCreateKind] = useState<CreateKind>('event');

  const openCreateForDate = (d: Date, kind: CreateKind = 'event') => {
    setCreateDate(d);
    setCreateKind(kind);
    setCreateOpen(true);
  };

  // ── Keyboard shortcuts ───────────────────────────────────────────────────
  useKeyboardShortcuts({
    onToday: () => navigate({ date: new Date() }),
    onPrev: () => {
      if (view === 'year') navigate({ date: addYears(date, -1) });
      else if (view === 'month') navigate({ date: addMonths(date, -1) });
      else if (view === 'week') navigate({ date: addWeeks(date, -1) });
      else navigate({ date: addDays(date, -1) });
    },
    onNext: () => {
      if (view === 'year') navigate({ date: addYears(date, 1) });
      else if (view === 'month') navigate({ date: addMonths(date, 1) });
      else if (view === 'week') navigate({ date: addWeeks(date, 1) });
      else navigate({ date: addDays(date, 1) });
    },
    onChangeView: (v) => navigate({ view: v }),
    onNewEvent: () => openCreateForDate(date, 'event'),
  });

  // ── Auth redirect ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (unauthorized) router.replace('/login');
  }, [unauthorized, router]);

  // ── Export / Import ────────────────────────────────────────────────────────
  const handleExportCalendar = async () => {
    try {
      const { events: toExport, failedSeries } = await collectEventsForExport({
        list: listEvents,
        get: getEvent,
        isVisible: isCalendarVisible,
      });
      if (toExport.length === 0) {
        showToast('There are no events to export', 'info');
        return;
      }
      const ics = exportEventsToICS(toExport);
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'calendar.ics';
      a.click();
      URL.revokeObjectURL(url);
      if (failedSeries > 0)
        showToast(`${failedSeries} repeating event(s) could not be exported`, 'error');
    } catch (err) {
      console.error('[handleExportCalendar]', err);
      showToast('Failed to export calendar', 'error');
    }
  };

  const handleImportCalendar = async (file: File) => {
    try {
      const text = await file.text();
      const { events: imported, skipped } = parseICS(text);
      if (imported.length === 0) {
        showToast(
          skipped > 0
            ? `None of the ${skipped} event(s) in the file could be read`
            : 'No events found in file',
          skipped > 0 ? 'error' : 'info',
        );
        return;
      }
      // importEvents creates all events then does a single refresh — no per-event skeleton flash
      const failed = await importEvents(imported);
      const notImported = failed + skipped;
      if (notImported > 0)
        showToast(
          `Imported ${imported.length - failed} event(s). ${notImported} could not be imported.`,
          'error',
        );
      else showToast(`Imported ${imported.length} event(s)`, 'success');
    } catch (err) {
      console.error('[handleImportCalendar]', err);
      showToast('Failed to import calendar file', 'error');
    }
  };

  // ── CRUD wrappers with toast feedback ─────────────────────────────────────
  const handleAddEvent = async (ev: CalendarEvent) => {
    try {
      await addEvent(ev);
      showToast('Event created', 'success');
      return true;
    } catch {
      showToast('Failed to create event', 'error');
      return false;
    }
  };

  const handleUpdateEvent = async (...args: Parameters<typeof updateEvent>) => {
    try {
      await updateEvent(...args);
      showToast('Event updated', 'success');
    } catch {
      showToast('Failed to update event', 'error');
    }
  };

  const handleRemoveEvent = async (...args: Parameters<typeof removeEvent>) => {
    try {
      await removeEvent(...args);
      showToast('Event deleted', 'success');
    } catch {
      showToast('Failed to delete event', 'error');
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <>
      {/* Thin progress bar so users know a CRUD op is in flight */}
      {mutating && (
        <div className="fixed top-0 left-0 z-[100] h-0.5 w-full animate-pulse bg-[#0B57D0]" />
      )}

      {/* Slow-load banner: shown when the API takes > 6 s to respond, so a long
          wait on a slow connection or a restarting server is not a silent
          skeleton that looks broken. */}
      {loadFailed && !loading && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 z-[90] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 shadow-lg dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          <span>We could not load your events.</span>
          <button
            type="button"
            className="rounded-full border border-red-300 px-3 py-1 font-semibold hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900"
            onClick={() => void refreshEvents()}
          >
            Try again
          </button>
        </div>
      )}
      {isApiSlow && !loadFailed && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 shadow-lg dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200"
        >
          <svg
            className="h-4 w-4 shrink-0 animate-spin"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 100 16v-4l-3 3 3 3v-4a8 8 0 01-8-8z"
            />
          </svg>
          <span>Still loading your calendar. This is taking longer than usual.</span>
        </div>
      )}
      <CalendarShell
        view={view}
        date={date}
        events={visibleEvents}
        loading={loading}
        calendars={calendars}
        visibleCalendarIds={visibleCalendarIds}
        onToggleCalendar={toggleCalendar}
        onCreateCalendar={createCalendar}
        onUpdateCalendar={updateCalendar}
        onDeleteCalendar={deleteCalendar}
        onChangeView={(v) => navigate({ view: v })}
        onChangeDate={(d) => navigate({ date: d })}
        onNavigate={navigate}
        onCreateEvent={openCreateForDate}
        onOpenEvent={openEventPopover}
        onPickSearchResult={handlePickSearchResult}
        onOpenDayPopover={openDayPopover}
        onExportCalendar={handleExportCalendar}
        onImportCalendar={handleImportCalendar}
      />

      <CreateEventModal
        open={createOpen}
        initialDate={createDate ?? date}
        initialKind={createKind}
        calendars={calendars}
        onClose={() => setCreateOpen(false)}
        onCreate={handleAddEvent}
      />

      <EventPopover
        key={eventPopoverKey}
        open={eventPopoverOpen}
        anchorRect={eventPopoverRect}
        event={activeEvent}
        onClose={closeEventPopover}
        onUpdate={handleUpdateEvent}
        onDelete={handleRemoveEvent}
      />

      <DayEventsPopover
        events={dayPopoverEvents}
        anchorRect={dayPopoverRect}
        date={dayPopoverDate}
        open={dayPopoverOpen}
        onClose={closeDayPopover}
        disableOutsideClose={eventPopoverOpen}
        onPickEvent={(eventId, rect) => openEventPopover(eventId, rect)}
      />
    </>
  );
}
