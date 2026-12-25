'use client';

import { useState } from 'react';
import { CalendarSelect } from '@/components/calendar/events/fields/CalendarSelect';
import { Dialog, primaryButton, quietButton } from '@/components/ui/Dialog';
import type { ImportTally } from '@/lib/api/events';
import { parseICS } from '@/lib/events/ical';

const events = (n: number) => (n === 1 ? '1 event' : `${n} events`);

function summary(tally: ImportTally, unread: number): string {
  const parts = [`${events(tally.created)} added.`];
  if (tally.skipped > 0) parts.push(`${events(tally.skipped)} already in your calendar.`);
  const failed = tally.failed + unread;
  if (failed > 0) parts.push(`${events(failed)} could not be imported.`);
  return parts.join(' ');
}

/** Adds the events of an .ics file to a calendar. */
export function ImportDialog(props: {
  onClose: () => void;
  onImport: (events: CalendarEvent[], calendarId?: string) => Promise<ImportTally>;
}) {
  const { onClose, onImport } = props;
  const [file, setFile] = useState<File | null>(null);
  const [calendarId, setCalendarId] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { events: found, skipped } = parseICS(await file.text());
      if (found.length === 0) setError('There are no events in this file.');
      else setResult(summary(await onImport(found, calendarId || undefined), skipped));
    } catch {
      setError('The file could not be imported. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Import"
      onClose={onClose}
      footer={
        result ? (
          <button type="button" className={primaryButton} onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button type="button" className={quietButton} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={primaryButton}
              disabled={!file || busy}
              aria-busy={busy}
              onClick={() => void run()}
            >
              {busy ? 'Importing' : 'Import'}
            </button>
          </>
        )
      }
    >
      {result ? (
        <p role="status" className="text-sm">
          {result}
        </p>
      ) : (
        <div className="space-y-4 text-sm">
          <p className="text-[var(--gcal-text-muted)]">
            Choose an iCalendar file (.ics), such as an export from Google Calendar, Outlook or
            Apple Calendar. Guests in the file are not invited.
          </p>
          <input
            type="file"
            accept=".ics,text/calendar"
            aria-label="Calendar file"
            className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-blue-50 file:px-4 file:py-2 file:text-sm file:font-medium file:text-[#0B57D0] dark:file:bg-gray-700 dark:file:text-blue-300"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setError(null);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <span>Add to calendar</span>
            <CalendarSelect value={calendarId} onChange={setCalendarId} />
          </div>
          {error && (
            <p role="alert" className="text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
