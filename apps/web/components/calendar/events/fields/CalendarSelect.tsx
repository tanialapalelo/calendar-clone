'use client';

import { isOwn, isWritable, useCalendarsApi } from '@/lib/calendars/useCalendarsApi';
import { inputClass } from './WhenFields';

export function CalendarSelect(props: {
  value: string;
  onChange: (id: string) => void;
  /** Tasks live only in your own calendars. */
  ownOnly?: boolean;
}) {
  const { calendars } = useCalendarsApi();
  const options = calendars.filter(props.ownOnly ? isOwn : isWritable);
  if (options.length === 0) return null;
  return (
    <select
      aria-label="Calendar"
      className={`${inputClass} max-w-full`}
      value={props.value || options[0]!.id}
      onChange={(e) => props.onChange(e.target.value)}
    >
      {options.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}
