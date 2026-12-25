'use client';

import { format, isValid } from 'date-fns';
import { useEffect, useState } from 'react';
import {
  describeRule,
  nthWeekday,
  type Preset,
  presetOf,
  presetRule,
} from '@/lib/events/recurrence-rule';
import { CustomRecurrenceDialog } from './CustomRecurrenceDialog';
import { inputClass } from './fields/WhenFields';

const NTH = ['', 'first', 'second', 'third', 'fourth'];

export default function RecurrencePicker(props: {
  value?: RecurrenceValue;
  onChange: (v: RecurrenceValue) => void;
  startDate?: Date;
  allDay?: boolean;
  timeZone?: string;
  /**
   * One occurrence of a series is being edited. Another date for it does not
   * change how the series repeats; the server moves the rule when all of it moves.
   */
  occurrence?: boolean;
}) {
  const { value, onChange, allDay = false, timeZone, occurrence } = props;
  const start = props.startDate && isValid(props.startDate) ? props.startDate : null;
  const rule = value?.rrule ?? null;
  const [preset, setPreset] = useState<Preset>(() => (start ? presetOf(rule, start) : 'none'));
  const [seriesRule] = useState(rule);
  const [customOpen, setCustomOpen] = useState(false);

  // "Weekly on Wednesday" is written into the rule. When the start date moves the
  // label follows it, so the rule has to as well, or the event would not fall on
  // its own first day.
  const startTime = start?.getTime() ?? null;
  useEffect(() => {
    if (startTime === null || !['weekly', 'monthly', 'monthlyNth'].includes(preset)) return;
    if (occurrence && rule === seriesRule) return;
    const next = presetRule(preset, new Date(startTime));
    if (next && presetOf(rule, new Date(startTime)) !== preset) onChange({ rrule: next });
    // Only a new start date or preset re-derives the rule.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startTime, preset]);

  const options: [Preset, string][] = [['none', 'Does not repeat']];
  if (start) {
    const { n } = nthWeekday(start);
    const day = format(start, 'EEEE');
    options.push(
      ['daily', 'Daily'],
      ['weekly', `Weekly on ${day}`],
      ['monthly', `Monthly on day ${start.getDate()}`],
      ['monthlyNth', `Monthly on the ${n === -1 ? 'last' : NTH[n]} ${day}`],
      ['yearly', `Annually on ${format(start, 'MMMM d')}`],
      ['weekday', 'Every weekday (Monday to Friday)'],
      ['custom', (preset === 'custom' && describeRule(rule, timeZone)) || 'Custom...'],
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Repeat"
        className={`${inputClass} max-w-full`}
        value={preset}
        onChange={(e) => {
          const next = e.target.value as Preset;
          if (next === 'custom') return setCustomOpen(true);
          setPreset(next);
          onChange({ rrule: start ? presetRule(next, start) : null });
        }}
      >
        {options.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
      {preset === 'custom' && (
        <button
          type="button"
          className="text-sm font-medium text-[#0B57D0] hover:underline dark:text-blue-300"
          onClick={() => setCustomOpen(true)}
        >
          Edit rule
        </button>
      )}
      {customOpen && (
        <CustomRecurrenceDialog
          startDate={start ?? new Date()}
          allDay={allDay}
          timeZone={timeZone}
          initialRule={rule}
          onClose={() => setCustomOpen(false)}
          onSave={(rrule) => {
            setPreset('custom');
            onChange({ rrule });
            setCustomOpen(false);
          }}
        />
      )}
    </div>
  );
}
