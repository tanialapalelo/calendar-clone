'use client';

import { format } from 'date-fns';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CalendarShell } from '@/components/calendar/CalendarShell';
import { CreateEventModal } from '@/components/calendar/events/CreateEventModal';
import { DayEventsPopover } from '@/components/calendar/events/DayEventsPopover';
import { type Answer, EventPopover } from '@/components/calendar/events/EventPopover';
import { InviteDialog } from '@/components/calendar/events/InviteDialog';
import { useChangePrompt } from '@/components/calendar/events/RecurrenceScopeModal';
import { ImportDialog } from '@/components/calendar/ImportDialog';
import { ShortcutsDialog } from '@/components/calendar/ShortcutsDialog';
import { useToast } from '@/components/ui/Toast';
import { getEvent, listEvents, nextOccurrence, restoreEvent, rsvpToEvent } from '@/lib/api/events';
import { getCalendarColor, isOwn, useCalendarsApi } from '@/lib/calendars/useCalendarsApi';
import { announceChange } from '@/lib/events/changed';
import { saveEventDraft } from '@/lib/events/draft';
import { collectEventsForExport } from '@/lib/events/export';
import { exportEventsToICS } from '@/lib/events/ical';
import { NO_TITLE } from '@/lib/events/title';
import { type SaveOptions, useEventsApi } from '@/lib/events/useEventsApi';
import { browserZone, whenFromEvent } from '@/lib/events/when';
import { stepDate, useCalendarNavigation } from '@/lib/hooks/useCalendarNavigation';
import { useKeyboardShortcuts } from '@/lib/hooks/useKeyboardShortcuts';
import { usePopoverState } from '@/lib/hooks/usePopoverState';
import { useReminders } from '@/lib/hooks/useReminders';
import { useSlowConnection } from '@/lib/hooks/useSlowConnection';
import { formatTime, useSettings } from '@/lib/settings/useSettings';
import type { CreateSlot } from '@/types/create-slot';

export default function CalendarPageClient() {
  const router = useRouter();
  const { showToast } = useToast();
  const { settings } = useSettings();
  const { view, date, range, navigate } = useCalendarNavigation();
  const { calendars, visibleCalendarIds, loaded: calendarsLoaded } = useCalendarsApi();
  const {
    events,
    addEvent,
    importEvents,
    updateEvent,
    removeEvent,
    mutate,
    unauthorized,
    loadFailed,
    refresh: refreshEvents,
    loading,
    mutating,
  } = useEventsApi(range);
  // True after 6 s of initial loading: a slow connection or a restarting server.
  const isApiSlow = useSlowConnection(loading);

  // ── What is shown, and in which colour ─────────────────────────────────────
  // An event you were invited to lives in somebody else's calendar. It is shown
  // with your own first one.
  const calendarColors = useMemo(
    () => new Map(calendars.map((c, i) => [c.id, getCalendarColor(c, i)])),
    [calendars],
  );
  const homeCalendar = calendars.find(isOwn)?.id;
  const shownIn = useCallback(
    (ev: CalendarEvent) =>
      ev.calendarId && calendarColors.has(ev.calendarId) ? ev.calendarId : homeCalendar,
    [calendarColors, homeCalendar],
  );
  const isCalendarVisible = useCallback(
    (ev: CalendarEvent) => {
      const id = shownIn(ev);
      return !calendarsLoaded || !id || visibleCalendarIds.has(id);
    },
    [calendarsLoaded, visibleCalendarIds, shownIn],
  );
  const { showDeclined, showCompletedTasks } = settings;
  const visibleEvents = useMemo(
    () =>
      events
        .filter(
          (ev) =>
            isCalendarVisible(ev) &&
            (showDeclined || ev.userRsvp !== 'declined') &&
            (showCompletedTasks || !ev.completedAt),
        )
        .map((ev) => ({
          ...ev,
          color: ev.ownColor ?? calendarColors.get(shownIn(ev) ?? '') ?? ev.color,
        })),
    [events, isCalendarVisible, showDeclined, showCompletedTasks, calendarColors, shownIn],
  );

  const popovers = usePopoverState(visibleEvents);
  const { closeEventPopover, openEventPopover } = popovers;

  // ── Dialogs ────────────────────────────────────────────────────────────────
  const [creating, setCreating] = useState<{ slot: CreateSlot; kind: 'event' | 'task' } | null>(
    null,
  );
  const [dialog, setDialog] = useState<'import' | 'shortcuts' | null>(null);
  const [inviting, setInviting] = useState<CalendarEvent | null>(null);
  const { ask, prompt } = useChangePrompt();

  const openCreate = (slot: CreateSlot | null, kind: CreateKind = 'event') => {
    if (kind === 'appointment') return router.push('/booking');
    // Without a slot: the next full hour of the day being looked at.
    const start = new Date(date);
    start.setHours(new Date().getHours() + 1, 0, 0, 0);
    setCreating({ slot: slot ?? { start }, kind });
  };

  // ── Changes ────────────────────────────────────────────────────────────────
  const lastUndo = useRef<(() => void) | null>(null);

  /** Runs a change and says how it went, with a way back when there is one. */
  const run = async (
    change: () => Promise<unknown>,
    done: string,
    failed: string,
    back?: () => Promise<unknown>,
  ): Promise<boolean> => {
    try {
      await change();
    } catch {
      showToast(failed, 'error');
      return false;
    }
    lastUndo.current = null;
    const undo =
      back &&
      (() => {
        // Once: the toast and the "z" key are two ways to the same undo.
        if (lastUndo.current !== undo) return;
        lastUndo.current = null;
        back().then(
          () => showToast('Undone', 'success'),
          () => showToast('That could not be undone', 'error'),
        );
      });
    if (undo) lastUndo.current = undo;
    showToast(done, 'success', undo && { label: 'Undo', onClick: undo });
    announceChange();
    return true;
  };

  const saveChange = (before: CalendarEvent, next: CalendarEvent, opts: SaveOptions) => {
    // Changing a whole series can give its occurrences new ids, so only a single
    // event or occurrence can be put back.
    const reversible = !opts.scope || opts.scope === 'this';
    return run(
      () => updateEvent(next, opts),
      next.isTask ? 'Task updated' : 'Event updated',
      'The change could not be saved',
      reversible ? () => updateEvent(before, opts) : undefined,
    );
  };

  const handleMove = async (next: CalendarEvent) => {
    const before = events.find((e) => e.id === next.id);
    const opts = before && (await ask(next, 'update'));
    if (opts) await saveChange(before, { ...next, color: before.color }, opts);
  };

  const handleToggleDone = (ev: CalendarEvent) => {
    closeEventPopover();
    void saveChange(
      ev,
      { ...ev, completedAt: ev.completedAt ? null : new Date().toISOString() },
      ev.isRecurringInstance ? { scope: 'this' } : {},
    );
  };

  const handleDelete = async (ev: CalendarEvent) => {
    closeEventPopover();
    const leaving = ev.access === 'guest';
    // A guest leaves the whole event.
    const opts = await ask(ev, 'delete', leaving ? { scopes: ['all'] } : {});
    if (!opts) return;
    const id = opts.scope === 'this' ? ev.id : (ev.recurringEventId ?? ev.id);
    const reversible = !leaving && opts.scope !== 'following';
    await run(
      () => removeEvent(ev, opts),
      leaving
        ? 'Removed from your calendar'
        : ev.isTask
          ? 'Task moved to trash'
          : 'Event moved to trash',
      'It could not be deleted',
      reversible ? () => mutate(() => restoreEvent(id)) : undefined,
    );
  };

  const handleRsvp = (ev: CalendarEvent, answer: Answer) => {
    void run(
      () => mutate(() => rsvpToEvent(ev.recurringEventId ?? ev.id, answer)),
      'Your answer was sent',
      'Your answer could not be saved',
    );
  };

  const handleDuplicate = (ev: CalendarEvent) => {
    const when = whenFromEvent(ev, browserZone());
    const mine = ev.access === undefined || ev.access === 'owner';
    saveEventDraft({
      title: ev.title === NO_TITLE ? '' : ev.title,
      start: when.start,
      end: when.end,
      allDay: when.allDay,
      guests: mine
        ? (ev.attendees ?? [])
            .filter((a) => a.email !== ev.organizer?.email)
            .map((a) => ({ email: a.email }))
        : [],
      location: ev.location ?? '',
      description: ev.description,
      calendarId: mine ? ev.calendarId : undefined,
      ownColor: ev.ownColor,
      notifications: mine ? ev.notifications : undefined,
      isTask: ev.isTask,
    });
    router.push(`/events/new?date=${when.start.slice(0, 10)}`);
  };

  // A search result can be anywhere in time. If it is on screen, open it; if
  // not, go to its day, where it can be opened. A series goes to its next date.
  const handlePickSearchResult = async (ev: CalendarEvent, rect: DOMRect) => {
    if (visibleEvents.some((e) => e.id === ev.id || e.recurringEventId === ev.id))
      return openEventPopover(ev.id, rect);
    const dayOf = (e: { start: string; startDate?: string | null }) =>
      ev.allDay ? new Date(`${(e.startDate ?? e.start).slice(0, 10)}T00:00:00`) : new Date(e.start);
    let day = dayOf(ev);
    if (ev.recurrence) {
      try {
        const next = await nextOccurrence(ev.id);
        day = dayOf({ start: next.startAt, startDate: next.startDate });
      } catch {
        // A finished series: its first date does.
      }
    }
    navigate({ date: day, view: 'day' });
  };

  // ── Reminders ──────────────────────────────────────────────────────────────
  useReminders(!unauthorized, (r) => {
    const time = r.allDay
      ? format(r.start, 'EEEE, MMMM d')
      : `${format(r.start, 'EEE, MMM d')}, ${formatTime(r.start, settings.timeFormat)}`;
    showToast(`${r.title}: ${time}`, 'info', {
      label: 'Show',
      onClick: () => navigate({ date: r.start, view: 'day' }),
    });
    if (
      settings.desktopNotifications &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        // The tag keeps two open tabs from showing it twice.
        const shown = new Notification(r.title, { body: time, tag: r.id });
        shown.onclick = () => window.focus();
      } catch {
        // Some phones only allow this from a service worker. The toast is there.
      }
    }
  });

  // ── Keyboard shortcuts ─────────────────────────────────────────────────────
  useKeyboardShortcuts({
    enabled: settings.keyboardShortcuts,
    onToday: () => navigate({ date: new Date() }),
    onPrev: () => navigate({ date: stepDate(view, date, -1) }),
    onNext: () => navigate({ date: stepDate(view, date, 1) }),
    onChangeView: (v) => navigate({ view: v }),
    onNewEvent: () => openCreate(null),
    onSearch: () => document.getElementById('event-search')?.focus(),
    onHelp: () => setDialog('shortcuts'),
    onUndo: () => lastUndo.current?.(),
    onSettings: () => router.push('/settings'),
  });

  useEffect(() => {
    if (unauthorized) router.replace('/login');
  }, [unauthorized, router]);

  const handleExport = async () => {
    try {
      const { events: toExport, failedSeries } = await collectEventsForExport({
        list: listEvents,
        get: getEvent,
        isVisible: isCalendarVisible,
      });
      if (toExport.length === 0) return showToast('There are no events to export', 'info');
      const blob = new Blob([exportEventsToICS(toExport)], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'calendar.ics';
      a.click();
      URL.revokeObjectURL(url);
      if (failedSeries > 0)
        showToast(`${failedSeries} repeating event(s) could not be exported`, 'error');
    } catch (err) {
      console.error('[handleExport]', err);
      showToast('The calendar could not be exported', 'error');
    }
  };

  return (
    <>
      {mutating && (
        <div className="fixed top-0 left-0 z-[100] h-0.5 w-full animate-pulse bg-[#0B57D0]" />
      )}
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
      {/* A long wait must not look like a broken page. */}
      {isApiSlow && !loadFailed && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 shadow-lg dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200"
        >
          <span
            aria-hidden="true"
            className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
          <span>Still loading your calendar. This is taking longer than usual.</span>
        </div>
      )}

      <CalendarShell
        view={view}
        date={date}
        events={visibleEvents}
        loading={loading}
        onNavigate={navigate}
        onCreateEvent={openCreate}
        onMoveEvent={(next) => void handleMove(next)}
        onOpenEvent={openEventPopover}
        onPickSearchResult={(ev, rect) => void handlePickSearchResult(ev, rect)}
        onOpenDayPopover={popovers.openDayPopover}
        onExportCalendar={() => void handleExport()}
        onImportCalendar={() => setDialog('import')}
        onShowShortcuts={() => setDialog('shortcuts')}
      />

      {creating && (
        <CreateEventModal
          slot={creating.slot}
          initialKind={creating.kind}
          onClose={() => setCreating(null)}
          onCreate={(ev) =>
            run(
              () => addEvent(ev),
              ev.isTask ? 'Task created' : 'Event created',
              ev.isTask ? 'The task could not be created' : 'The event could not be created',
            )
          }
        />
      )}
      <DayEventsPopover
        events={popovers.dayPopoverEvents}
        anchorRect={popovers.dayPopoverRect}
        date={popovers.dayPopoverDate}
        open={popovers.dayPopoverOpen}
        onClose={popovers.closeDayPopover}
        onPickEvent={openEventPopover}
      />
      <EventPopover
        key={popovers.eventPopoverKey}
        open={popovers.eventPopoverOpen}
        anchorRect={popovers.eventPopoverRect}
        event={popovers.activeEvent}
        onClose={closeEventPopover}
        onDelete={(ev) => void handleDelete(ev)}
        onRsvp={handleRsvp}
        onToggleDone={handleToggleDone}
        onDuplicate={handleDuplicate}
        onInvite={(ev) => {
          closeEventPopover();
          setInviting(ev);
        }}
      />
      {prompt}
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {dialog === 'import' && (
        <ImportDialog onClose={() => setDialog(null)} onImport={importEvents} />
      )}
      {inviting && (
        <InviteDialog
          event={inviting}
          onClose={() => setInviting(null)}
          onSent={() => void refreshEvents({ silent: true })}
        />
      )}
    </>
  );
}
