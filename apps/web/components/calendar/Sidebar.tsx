'use client';

import { CheckIcon, MoreVerticalIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { CreateMenu } from '@/components/calendar/CreateMenu';
import { DatePickerCore } from '@/components/calendar/DatePickerCore';
import { inputClass } from '@/components/calendar/events/fields/WhenFields';
import { ShareCalendarDialog } from '@/components/calendar/ShareCalendarDialog';
import { Dialog, primaryButton, quietButton } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { PALETTE, PALETTE_NAMES } from '@/constants';
import {
  type ApiCalendar,
  getCalendarColor,
  isOwn,
  useCalendarsApi,
} from '@/lib/calendars/useCalendarsApi';
import { menuItem, menuPanel, useMenu } from '@/lib/hooks/useMenu';

type Action = 'only' | 'edit' | 'share' | 'export' | 'remove';

function CalendarMenu(props: { calendar: ApiCalendar; onAction: (a: Action) => void }) {
  const { calendar, onAction } = props;
  const { open, setOpen, ref } = useMenu();
  const own = isOwn(calendar);
  const items: [Action, string, boolean][] = [
    ['only', 'Display this only', true],
    ['edit', 'Edit name and color', own],
    ['share', 'Share', own || calendar.access === 'manager'],
    ['export', 'Export', calendar.access !== 'freeBusy'],
    ['remove', own ? 'Delete' : 'Remove from list', true],
  ];
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label={`Options for ${calendar.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full opacity-100 group-hover:opacity-100 hover:bg-[var(--gcal-bg-hover)] focus-visible:opacity-100 aria-expanded:opacity-100 sm:opacity-0"
      >
        <MoreVerticalIcon size={16} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className={`${menuPanel} top-full right-0 w-52`}>
          {items
            .filter(([, , allowed]) => allowed)
            .map(([action, label]) => (
              <button
                key={action}
                type="button"
                role="menuitem"
                className={menuItem}
                onClick={() => {
                  setOpen(false);
                  onAction(action);
                }}
              >
                {label}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/** Name and colour, for a new calendar and an existing one. */
function CalendarDialog(props: {
  calendar?: ApiCalendar;
  onSave: (name: string, color: string) => Promise<void>;
  onClose: () => void;
}) {
  const { calendar, onSave, onClose } = props;
  const { showToast } = useToast();
  const [name, setName] = useState(calendar?.name ?? '');
  const [color, setColor] = useState(calendar?.color ?? '#039BE5');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await onSave(name.trim(), color);
      onClose();
    } catch {
      showToast('The calendar could not be saved', 'error');
      setSaving(false);
    }
  };

  return (
    <Dialog title={calendar ? 'Edit calendar' : 'New calendar'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          autoFocus
          aria-label="Calendar name"
          placeholder="Name"
          maxLength={100}
          className={`${inputClass} w-full`}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div role="radiogroup" aria-label="Color" className="mt-4 flex flex-wrap gap-3">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color.toUpperCase() === c}
              aria-label={PALETTE_NAMES[c]}
              title={PALETTE_NAMES[c]}
              onClick={() => setColor(c)}
              style={{ backgroundColor: c }}
              className="flex h-7 w-7 items-center justify-center rounded-full text-white"
            >
              {color.toUpperCase() === c && <CheckIcon size={16} aria-hidden="true" />}
            </button>
          ))}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={quietButton} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={!name.trim() || saving}>
            {calendar ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function Sidebar(props: {
  selectedDate: Date;
  onPickDate: (d: Date) => void;
  onCreate: (kind: CreateKind) => void;
}) {
  const { selectedDate, onPickDate, onCreate } = props;
  const api = useCalendarsApi();
  const { calendars, offers, visibleCalendarIds } = api;
  const { showToast } = useToast();
  const [dialog, setDialog] = useState<
    { kind: 'new' } | { kind: 'edit' | 'share' | 'remove'; calendar: ApiCalendar } | null
  >(null);
  const close = () => setDialog(null);

  const attempt = async (change: Promise<void>, failed: string) => {
    try {
      await change;
    } catch {
      // Without this the click did nothing and said nothing.
      showToast(failed, 'error');
    }
  };

  const act = (calendar: ApiCalendar, action: Action) => {
    if (action === 'only') api.showOnly(calendar.id);
    else if (action === 'export') {
      const link = document.createElement('a');
      link.href = `/v1/calendars/${encodeURIComponent(calendar.id)}/export.ics`;
      link.download = '';
      link.click();
    } else if (action === 'remove' && !isOwn(calendar))
      void attempt(api.leaveCalendar(calendar.id), `Could not remove “${calendar.name}”`);
    else setDialog({ kind: action, calendar });
  };

  const row = (cal: ApiCalendar) => {
    const color = getCalendarColor(cal, calendars.indexOf(cal));
    const visible = visibleCalendarIds.has(cal.id);
    return (
      <li key={cal.id} className="group flex items-center rounded-full pr-1 pl-2">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 shrink-0"
            style={{ accentColor: color }}
            checked={visible}
            onChange={() => api.toggleCalendar(cal.id)}
          />
          <span className="truncate" title={cal.owner?.email ?? cal.name}>
            {cal.name}
            {cal.owner && (
              <span className="text-[var(--gcal-text-muted)]">
                {' '}
                {cal.owner.name ?? cal.owner.email}
              </span>
            )}
          </span>
        </label>
        <CalendarMenu calendar={cal} onAction={(a) => act(cal, a)} />
      </li>
    );
  };

  const mine = calendars.filter(isOwn);
  const others = calendars.filter((c) => !isOwn(c));
  const heading = 'py-1 pl-2 text-sm font-medium';

  return (
    <>
      <div className="flex h-full w-full flex-col gap-4 overflow-y-auto px-3 pt-2 pb-6 text-[var(--gcal-text)]">
        <div>
          <CreateMenu onSelect={onCreate} />
        </div>
        <DatePickerCore selected={selectedDate} onSelect={onPickDate} density="sidebar" />

        {offers.length > 0 && (
          <section aria-label="Calendars shared with you">
            {offers.map((o) => (
              <div
                key={o.id}
                className="mb-2 rounded-xl border border-[var(--gcal-border)] bg-[var(--bg-surface)] p-3 text-sm"
              >
                <p className="break-words">
                  {o.owner.name ?? o.owner.email} shared “{o.name}” with you
                </p>
                <div className="mt-1 -ml-4 flex">
                  <button
                    type="button"
                    className={quietButton}
                    onClick={() =>
                      void attempt(api.acceptOffer(o.id), 'The calendar could not be added')
                    }
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    className={quietButton}
                    onClick={() => void attempt(api.leaveCalendar(o.id), 'That did not work')}
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        <section aria-label="My calendars">
          <div className="flex items-center justify-between pr-1">
            <h2 className={heading}>My calendars</h2>
            <button
              type="button"
              aria-label="Add calendar"
              title="Add calendar"
              onClick={() => setDialog({ kind: 'new' })}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
            >
              <PlusIcon size={16} aria-hidden="true" />
            </button>
          </div>
          <ul>{mine.map(row)}</ul>
        </section>
        {others.length > 0 && (
          <section aria-label="Other calendars">
            <h2 className={heading}>Other calendars</h2>
            <ul>{others.map(row)}</ul>
          </section>
        )}
      </div>

      {dialog?.kind === 'new' && <CalendarDialog onClose={close} onSave={api.createCalendar} />}
      {dialog?.kind === 'edit' && (
        <CalendarDialog
          calendar={dialog.calendar}
          onClose={close}
          onSave={(name, color) => api.updateCalendar(dialog.calendar.id, { name, color })}
        />
      )}
      {dialog?.kind === 'share' && (
        <ShareCalendarDialog calendar={dialog.calendar} onClose={close} />
      )}
      {dialog?.kind === 'remove' && (
        <Dialog
          title={`Delete “${dialog.calendar.name}”?`}
          onClose={close}
          footer={
            <>
              <button type="button" className={quietButton} onClick={close}>
                Cancel
              </button>
              <button
                type="button"
                className="rounded-full bg-red-700 px-5 py-2 text-sm font-medium text-white hover:bg-red-800"
                onClick={() => {
                  close();
                  void attempt(
                    api.deleteCalendar(dialog.calendar.id),
                    `Could not delete “${dialog.calendar.name}”`,
                  );
                }}
              >
                Delete
              </button>
            </>
          }
        >
          <p className="text-sm">
            All its events are deleted for good, also for the people it is shared with. They do not
            go to the trash.
          </p>
        </Dialog>
      )}
    </>
  );
}
