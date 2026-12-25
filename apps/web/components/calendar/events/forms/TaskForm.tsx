'use client';

import { addMinutes, parseISO } from 'date-fns';
import { useState } from 'react';
import { CalendarSelect } from '@/components/calendar/events/fields/CalendarSelect';
import { inputClass } from '@/components/calendar/events/fields/WhenFields';
import RecurrencePicker from '@/components/calendar/events/RecurrencePicker';
import { primaryButton, quietButton } from '@/components/ui/Dialog';
import { toLocalDateTimeInputValue } from '@/lib/date';
import { MAX_TITLE_LENGTH, titleForSave } from '@/lib/events/title';
import { type When, whenError, whenFields, whenFromSlot } from '@/lib/events/when';
import { useSettings } from '@/lib/settings/useSettings';
import type { CreateSlot } from '@/types/create-slot';

/** A timed task has a moment, not a length; on the grid it needs a little height. */
const TASK_MINUTES = 30;

export function TaskForm(props: {
  slot: CreateSlot;
  onClose: () => void;
  onCreate: (event: CalendarEvent) => void | Promise<unknown>;
}) {
  const { slot, onClose, onCreate } = props;
  const { settings } = useSettings();
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState<When>(() =>
    whenFromSlot({ start: slot.start, allDay: slot.allDay }, TASK_MINUTES),
  );
  const [recurrence, setRecurrence] = useState<RecurrenceValue>({ rrule: null });
  const [description, setDescription] = useState('');
  const [calendarId, setCalendarId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setStart = (start: string) => {
    const at = parseISO(start);
    const end = when.allDay || Number.isNaN(at.getTime()) ? at : addMinutes(at, TASK_MINUTES);
    setWhen({
      ...when,
      start,
      end: Number.isNaN(end.getTime()) ? start : toLocalDateTimeInputValue(end),
    });
  };

  const submit = async () => {
    if (saving) return;
    const problem = whenError(when);
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await onCreate({
        id: crypto.randomUUID(),
        title: titleForSave(title),
        ...whenFields(when),
        isTask: true,
        calendarId: calendarId || undefined,
        description: description.trim() || undefined,
        recurrence: recurrence.rrule,
        notifications: when.allDay ? [] : settings.defaultReminders,
        color: '',
        ownColor: null,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      noValidate
      className="space-y-4 px-5 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        type="text"
        aria-label="Title"
        className="w-full border-b border-[var(--gcal-border)] bg-transparent py-2 text-xl text-[var(--gcal-text)] placeholder:text-[var(--gcal-text-muted)] focus:border-[#0B57D0] focus:outline-none"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={MAX_TITLE_LENGTH}
        placeholder="Add title"
        autoFocus
      />
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          aria-label="Date"
          className={inputClass}
          value={when.start.slice(0, 10)}
          onChange={(e) => setStart(`${e.target.value}T${when.start.slice(11, 16)}`)}
        />
        {!when.allDay && (
          <input
            type="time"
            aria-label="Time"
            className={inputClass}
            value={when.start.slice(11, 16)}
            onChange={(e) => setStart(`${when.start.slice(0, 10)}T${e.target.value}`)}
          />
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[#0B57D0]"
            checked={when.allDay}
            onChange={(e) =>
              setWhen(
                whenFromSlot(
                  {
                    start: parseISO(
                      `${when.start.slice(0, 10)}T${e.target.checked ? '00:00' : '09:00'}`,
                    ),
                    allDay: e.target.checked,
                  },
                  TASK_MINUTES,
                ),
              )
            }
          />
          All day
        </label>
      </div>
      <RecurrencePicker
        value={recurrence}
        onChange={setRecurrence}
        startDate={parseISO(when.start)}
        allDay={when.allDay}
      />
      <textarea
        aria-label="Description"
        placeholder="Add description"
        rows={3}
        maxLength={8000}
        className={`${inputClass} w-full`}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <CalendarSelect value={calendarId} onChange={setCalendarId} ownOnly />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className={quietButton} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={primaryButton} disabled={saving} aria-busy={saving}>
          Save
        </button>
      </div>
    </form>
  );
}
