import { describe, expect, it } from 'vitest';
import { formatIsoDate, parseIsoDateOrToday } from './date';

const sameDay = (a: Date, b: Date) => formatIsoDate(a) === formatIsoDate(b);

describe('parseIsoDateOrToday', () => {
  it('reads a valid date as local midnight', () => {
    const d = parseIsoDateOrToday('2026-12-22');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 22, 0]);
  });

  it.each([null, '', 'garbage', '2026-13-01', '2026-02-30', '2026-02-31', '2027-02-29'])(
    'falls back to today for %j, never an invalid or rolled-over date',
    (value) => {
      const d = parseIsoDateOrToday(value);
      expect(Number.isNaN(d.getTime())).toBe(false);
      expect(sameDay(d, new Date())).toBe(true);
    },
  );

  it('accepts a leap day in a leap year', () => {
    expect(formatIsoDate(parseIsoDateOrToday('2028-02-29'))).toBe('2028-02-29');
  });
});
