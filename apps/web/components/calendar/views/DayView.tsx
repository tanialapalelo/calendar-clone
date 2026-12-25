'use client';

import { addDays, startOfDay } from 'date-fns';
import { useMemo } from 'react';
import { TimeGrid } from './TimeGrid';
import type { ViewProps } from './view-props';

/** One day, or a few in a row (the 4 day view). */
export function DayView({ date, count = 1, ...rest }: ViewProps & { count?: number }) {
  const first = startOfDay(date).getTime();
  const days = useMemo(
    () => Array.from({ length: count }, (_, i) => addDays(first, i)),
    [first, count],
  );
  return <TimeGrid days={days} allDayTestId="day-all-day-row" {...rest} />;
}
