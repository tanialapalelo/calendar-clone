'use client';

import { format, isSameDay, isSameMonth } from 'date-fns';
import { shortDaysOfWeek, weekdayOrder } from '@/constants';
import { useNow } from '@/lib/hooks/useNow';
import { generateMonthGrid } from '@/lib/month-grid';
import { useSettings } from '@/lib/settings/useSettings';

export function YearMiniView(props: {
  monthDate: Date;
  onPickMonth?: (date: Date) => void;
  onOpenDayPopover?: (date: Date, rect: DOMRect) => void;
}) {
  const { monthDate, onPickMonth, onOpenDayPopover } = props;
  const { weekStart } = useSettings().settings;
  const now = useNow();
  const cells = generateMonthGrid(monthDate, undefined, weekStart);

  return (
    <section className="p-2" aria-label={format(monthDate, 'MMMM yyyy')}>
      <button
        type="button"
        onClick={() => onPickMonth?.(monthDate)}
        className="mb-1 rounded px-2 py-1 text-sm font-medium text-[var(--gcal-text)] hover:bg-[var(--gcal-bg-hover)]"
      >
        {format(monthDate, 'MMMM')}
      </button>
      <div className="grid grid-cols-7 text-center text-[11px]">
        {weekdayOrder(weekStart).map((d) => (
          <div key={d} className="py-1 text-[var(--gcal-text-muted)]" aria-hidden="true">
            {shortDaysOfWeek[d]}
          </div>
        ))}
        {cells.map(({ date }) => {
          const inMonth = isSameMonth(date, monthDate);
          const isToday = inMonth && isSameDay(date, now);
          return (
            <button
              key={date.getTime()}
              type="button"
              aria-label={format(date, 'MMMM d, yyyy')}
              onClick={(e) => onOpenDayPopover?.(date, e.currentTarget.getBoundingClientRect())}
              className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full ${
                isToday
                  ? 'bg-[#1a73e8] font-medium text-white'
                  : `hover:bg-[var(--gcal-bg-hover)] ${inMonth ? 'text-[var(--gcal-text)]' : 'text-[var(--gcal-text-muted)] opacity-60'}`
              }`}
            >
              {format(date, 'd')}
            </button>
          );
        })}
      </div>
    </section>
  );
}
