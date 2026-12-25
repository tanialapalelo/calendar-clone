'use client';

import { parseISO } from 'date-fns';
import { useState } from 'react';
import { CalendarSelect } from '@/components/calendar/events/fields/CalendarSelect';
import { inputClass } from '@/components/calendar/events/fields/WhenFields';
import RecurrencePicker from '@/components/calendar/events/RecurrencePicker';
import { primaryButton, quietButton } from '@/components/ui/Dialog';
import { storedHtml, textToHtml } from '@/lib/events/sanitize-html';
import { MAX_TITLE_LENGTH, titleForSave } from '@/lib/events/title';
import {
  type When,
  whenError,
  whenFields,
  withAllDay,
  withMinutes,
  withStart,
} from '@/lib/events/when';
import { useSettings } from '@/lib/settings/useSettings';

/** A timed task has a moment, not a length; on the grid it needs a little height. */
const TASK_MINUTES = 30;

export function TaskForm(props: {
  /** Shared with the event form, so switching between them loses nothing. */
  title: string;
  onTitle: (title: string) => void;
  when: When;
  onWhen: (when: When) => void;
  onClose: () => void;
  onCreate: (event: CalendarEvent) => void | Promise<unknown>;
}) {
  const { title, onTitle, when, onWhen, onClose, onCreate } = props;
  const { settings } = useSettings();
  const [recurrence, setRecurrence] = useState<RecurrenceValue>({ rrule: null });
  const [description, setDescription] = useState('');
  const [calendarId, setCalendarId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [day = '', time = ''] = when.start.split('T');

  const submit = async () => {
    if (saving) return;
    const taskWhen = withMinutes(when, TASK_MINUTES);
    const problem = whenError(taskWhen);
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await onCreate({
        id: crypto.randomUUID(),
        title: titleForSave(title),
        ...whenFields(taskWhen),
        isTask: true,
        calendarId: calendarId || undefined,
        description: description.trim() ? storedHtml(textToHtml(description.trim())) : undefined,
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
        onChange={(e) => onTitle(e.target.value)}
        maxLength={MAX_TITLE_LENGTH}
        placeholder="Add title"
        autoFocus
      />
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          aria-label="Date"
          className={inputClass}
          value={day}
          onChange={(e) => onWhen(withStart(when, `${e.target.value}T${time}`))}
        />
        {!when.allDay && (
          <input
            type="time"
            aria-label="Time"
            className={inputClass}
            value={time}
            onChange={(e) => onWhen(withStart(when, `${day}T${e.target.value}`))}
          />
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[#0B57D0]"
            checked={when.allDay}
            onChange={(e) => onWhen(withAllDay(when, e.target.checked, TASK_MINUTES))}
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
