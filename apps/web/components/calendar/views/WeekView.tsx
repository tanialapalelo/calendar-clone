'use client';

import { addDays, startOfWeek } from 'date-fns';
import { useMemo } from 'react';
import { useSettings } from '@/lib/settings/useSettings';
import { TimeGrid } from './TimeGrid';
import type { ViewProps } from './view-props';

export function WeekView({ date, ...rest }: ViewProps) {
  const { weekStart, showWeekends } = useSettings().settings;
  const first = startOfWeek(date, { weekStartsOn: weekStart }).getTime();
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => addDays(first, i)).filter(
        (d) => showWeekends || (d.getDay() !== 0 && d.getDay() !== 6),
      ),
    [first, showWeekends],
  );
  return <TimeGrid days={days} {...rest} />;
}
