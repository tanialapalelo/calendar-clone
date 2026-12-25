'use client';

import { useMemo } from 'react';
import { type When, withAllDay, withStart } from '@/lib/events/when';
import { useSettings } from '@/lib/settings/useSettings';

export const inputClass =
  'rounded-md border border-[var(--gcal-border)] bg-[var(--bg-surface)] px-2.5 py-2 text-sm text-[var(--gcal-text)] focus:border-[#0B57D0] focus:outline-none dark:[color-scheme:dark]';

function zoneNames(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [];
  }
}

export function TimeZoneSelect(props: {
  value: string;
  onChange: (tz: string) => void;
  label: string;
  /** Adds an empty choice with this text. */
  none?: string;
}) {
  const { value } = props;
  const zones = useMemo(() => {
    const names = zoneNames();
    return value && !names.includes(value) ? [value, ...names] : names;
  }, [value]);
  return (
    <select
      aria-label={props.label}
      className={`${inputClass} max-w-full`}
      value={value}
      onChange={(e) => props.onChange(e.target.value)}
    >
      {props.none !== undefined && <option value="">{props.none}</option>}
      {zones.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, ' ')}
        </option>
      ))}
    </select>
  );
}

/** Start and end of an event, the way every form asks for them. */
export function WhenFields(props: {
  value: When;
  onChange: (w: When) => void;
  showTimeZone?: boolean;
}) {
  const { value: w, onChange, showTimeZone } = props;
  const { defaultDuration } = useSettings().settings;
  // Split, not cut at fixed places: an empty date leaves "T09:00".
  const [startDay = '', startTime = ''] = w.start.split('T');
  const [endDay = '', endTime = ''] = w.end.split('T');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          aria-label="Start date"
          className={inputClass}
          value={startDay}
          onChange={(e) => onChange(withStart(w, `${e.target.value}T${startTime}`))}
        />
        {!w.allDay && (
          <input
            type="time"
            aria-label="Start time"
            className={inputClass}
            value={startTime}
            onChange={(e) => onChange(withStart(w, `${startDay}T${e.target.value}`))}
          />
        )}
        <span className="text-sm text-[var(--gcal-text-muted)]">to</span>
        {!w.allDay && (
          <input
            type="time"
            aria-label="End time"
            className={inputClass}
            value={endTime}
            onChange={(e) => onChange({ ...w, end: `${endDay}T${e.target.value}` })}
          />
        )}
        <input
          type="date"
          aria-label="End date"
          className={inputClass}
          value={endDay}
          onChange={(e) => onChange({ ...w, end: `${e.target.value}T${endTime}` })}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--gcal-text)]">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[#0B57D0]"
            checked={w.allDay}
            onChange={(e) => onChange(withAllDay(w, e.target.checked, defaultDuration))}
          />
          All day
        </label>
        {showTimeZone && !w.allDay && (
          <TimeZoneSelect
            label="Time zone"
            value={w.timeZone}
            onChange={(timeZone) => onChange({ ...w, timeZone })}
          />
        )}
      </div>
    </div>
  );
}
