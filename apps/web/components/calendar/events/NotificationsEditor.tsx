'use client';

import { XIcon } from 'lucide-react';
import { notificationOption, unitOfTimeOptions } from '@/constants';
import { inputClass } from './fields/WhenFields';

/** The longest reminder the API keeps: four weeks. */
const MAX_AMOUNT = { minutes: 40320, hours: 672, days: 28, weeks: 4 };
const MAX_REMINDERS = 10;

export default function NotificationsEditor(props: {
  value?: NotificationItem[];
  onChange: (next: NotificationItem[]) => void;
  max?: number;
}) {
  const { value = [], onChange, max = MAX_REMINDERS } = props;
  const update = (id: string, patch: Partial<NotificationItem>) =>
    onChange(
      value.map((n) => {
        if (n.id !== id) return n;
        const next = { ...n, ...patch };
        return { ...next, amount: Math.min(Math.max(next.amount, 0), MAX_AMOUNT[next.unit]) };
      }),
    );

  return (
    <div className="space-y-2">
      {value.map((n) => (
        <div key={n.id} className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Reminder type"
            className={inputClass}
            value={n.method}
            onChange={(e) => update(n.id, { method: e.target.value })}
          >
            {notificationOption.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            type="number"
            aria-label="Reminder amount"
            min={0}
            max={MAX_AMOUNT[n.unit]}
            className={`${inputClass} w-20`}
            value={n.amount}
            onChange={(e) => update(n.id, { amount: Math.floor(Number(e.target.value)) || 0 })}
          />
          <select
            aria-label="Reminder unit"
            className={inputClass}
            value={n.unit}
            onChange={(e) => update(n.id, { unit: e.target.value as NotificationItem['unit'] })}
          >
            {unitOfTimeOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label.toLowerCase()}
              </option>
            ))}
          </select>
          <span className="text-sm text-[var(--gcal-text-muted)]">
            {n.anchor === 'end' ? 'before the end' : 'before'}
          </span>
          <button
            type="button"
            aria-label="Remove notification"
            onClick={() => onChange(value.filter((x) => x.id !== n.id))}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--gcal-text-muted)] hover:bg-[var(--gcal-bg-hover)]"
          >
            <XIcon size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
      {value.length < max && (
        <button
          type="button"
          onClick={() =>
            onChange([
              ...value,
              { id: crypto.randomUUID(), method: 'notification', amount: 30, unit: 'minutes' },
            ])
          }
          className="py-1.5 text-sm font-medium text-[#0B57D0] hover:underline dark:text-blue-300"
        >
          Add notification
        </button>
      )}
    </div>
  );
}
