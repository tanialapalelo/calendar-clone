'use client';

import { addMonths, format } from 'date-fns';
import { useState } from 'react';
import { weekdayOrder } from '@/constants';
import { Dialog, primaryButton, quietButton } from '@/components/ui/Dialog';
import {
  DAY_CODES,
  describeRule,
  formatRule,
  type Freq,
  nthWeekday,
  parseRule,
  type Rule,
} from '@/lib/events/recurrence-rule';
import { useSettings } from '@/lib/settings/useSettings';
import { inputClass } from './fields/WhenFields';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const UNITS: [Freq, string][] = [
  ['DAILY', 'day'],
  ['WEEKLY', 'week'],
  ['MONTHLY', 'month'],
  ['YEARLY', 'year'],
];
const NTH = ['', 'first', 'second', 'third', 'fourth'];

export function CustomRecurrenceDialog(props: {
  startDate: Date;
  allDay: boolean;
  timeZone?: string;
  initialRule?: string | null;
  onSave: (rrule: string) => void;
  onClose: () => void;
}) {
  const { startDate, allDay, timeZone, initialRule, onSave, onClose } = props;
  const { weekStart } = useSettings().settings;
  const { n, code } = nthWeekday(startDate);
  const [rule, setRule] = useState<Rule>(
    () =>
      parseRule(initialRule, timeZone) ?? {
        freq: 'WEEKLY',
        interval: 1,
        byDay: [code],
        byMonthDay: [],
        other: [],
      },
  );
  const patch = (p: Partial<Rule>) => setRule((r) => ({ ...r, ...p }));

  const setFreq = (freq: Freq) =>
    patch({
      freq,
      byDay: freq === 'WEEKLY' ? [code] : [],
      byMonthDay: freq === 'MONTHLY' ? [startDate.getDate()] : [],
      other: [],
    });
  const toggleDay = (day: string) => {
    const next = rule.byDay.includes(day)
      ? rule.byDay.filter((d) => d !== day)
      : [...rule.byDay, day];
    // A weekly rule needs a day.
    if (next.length > 0) patch({ byDay: DAY_CODES.filter((c) => next.includes(c)) });
  };
  const text = formatRule(rule, allDay, timeZone);
  const ends = rule.until ? 'on' : rule.count ? 'after' : 'never';

  return (
    <Dialog
      title="Custom recurrence"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={quietButton} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryButton} onClick={() => onSave(text)}>
            Done
          </button>
        </>
      }
    >
      <div className="space-y-5 pt-1">
        <div className="flex items-center gap-2 text-sm">
          <span>Repeat every</span>
          <input
            type="number"
            aria-label="Interval"
            min={1}
            max={99}
            className={`${inputClass} w-16`}
            value={rule.interval}
            onChange={(e) =>
              patch({
                interval: Math.min(99, Math.max(1, Math.floor(Number(e.target.value)) || 1)),
              })
            }
          />
          <select
            aria-label="Unit"
            className={inputClass}
            value={rule.freq}
            onChange={(e) => setFreq(e.target.value as Freq)}
          >
            {UNITS.map(([v, label]) => (
              <option key={v} value={v}>
                {rule.interval === 1 ? label : `${label}s`}
              </option>
            ))}
          </select>
        </div>

        {rule.freq === 'WEEKLY' && (
          <fieldset>
            <legend className="mb-2 text-sm">Repeat on</legend>
            <div className="flex gap-1.5">
              {weekdayOrder(weekStart).map((d) => {
                const on = rule.byDay.includes(DAY_CODES[d]!);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-label={DAYS[d]}
                    aria-pressed={on}
                    onClick={() => toggleDay(DAY_CODES[d]!)}
                    className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-medium ${
                      on
                        ? 'bg-[#0B57D0] text-white'
                        : 'bg-[var(--gcal-bg-hover)] text-[var(--gcal-text)]'
                    }`}
                  >
                    {DAYS[d]!.charAt(0)}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {rule.freq === 'MONTHLY' && (
          <select
            aria-label="Day of the month"
            className={inputClass}
            value={rule.byDay.length > 0 ? 'nth' : 'day'}
            onChange={(e) =>
              patch(
                e.target.value === 'nth'
                  ? { byDay: [`${n}${code}`], byMonthDay: [] }
                  : { byDay: [], byMonthDay: [startDate.getDate()] },
              )
            }
          >
            <option value="day">
              On day {rule.byMonthDay.length > 0 ? rule.byMonthDay.join(', ') : startDate.getDate()}
            </option>
            <option value="nth">
              On the {n === -1 ? 'last' : NTH[n]} {DAYS[startDate.getDay()]}
            </option>
          </select>
        )}

        <fieldset className="space-y-2 text-sm">
          <legend className="mb-2">Ends</legend>
          <label className="flex items-center gap-3">
            <input
              type="radio"
              name="ends"
              className="h-4 w-4 accent-[#0B57D0]"
              checked={ends === 'never'}
              onChange={() => patch({ until: undefined, count: undefined })}
            />
            Never
          </label>
          <div className="flex items-center gap-3">
            <label className="flex w-20 items-center gap-3">
              <input
                type="radio"
                name="ends"
                className="h-4 w-4 accent-[#0B57D0]"
                checked={ends === 'on'}
                onChange={() =>
                  patch({ until: format(addMonths(startDate, 3), 'yyyy-MM-dd'), count: undefined })
                }
              />
              On
            </label>
            <input
              type="date"
              aria-label="End date of the series"
              className={`${inputClass} disabled:opacity-50`}
              disabled={ends !== 'on'}
              min={format(startDate, 'yyyy-MM-dd')}
              value={rule.until ?? ''}
              onChange={(e) => e.target.value && patch({ until: e.target.value })}
            />
          </div>
          <div className="flex items-center gap-3">
            <label className="flex w-20 items-center gap-3">
              <input
                type="radio"
                name="ends"
                className="h-4 w-4 accent-[#0B57D0]"
                checked={ends === 'after'}
                onChange={() => patch({ count: 10, until: undefined })}
              />
              After
            </label>
            <input
              type="number"
              aria-label="Number of times"
              min={1}
              max={999}
              className={`${inputClass} w-20 disabled:opacity-50`}
              disabled={ends !== 'after'}
              value={rule.count ?? 10}
              onChange={(e) =>
                patch({
                  count: Math.min(999, Math.max(1, Math.floor(Number(e.target.value)) || 1)),
                })
              }
            />
            <span>times</span>
          </div>
        </fieldset>
        <p className="text-sm text-[var(--gcal-text-muted)]">{describeRule(text, timeZone)}</p>
      </div>
    </Dialog>
  );
}
