import { describe, expect, it } from 'vitest';
import { allDayFields } from './all-day';

describe('allDayFields', () => {
  it('covers one day: the end is the next midnight, exclusive', () => {
    expect(allDayFields('2026-12-19', '2026-12-19')).toEqual({
      startDate: '2026-12-19',
      endDate: '2026-12-20',
      start: '2026-12-19T00:00:00.000Z',
      end: '2026-12-20T00:00:00.000Z',
    });
  });

  it('covers several days, inclusive of the last', () => {
    const f = allDayFields('2026-12-30', '2027-01-02');
    expect(f.startDate).toBe('2026-12-30');
    expect(f.endDate).toBe('2027-01-03');
  });

  it('treats an end before the start as a one-day event', () => {
    expect(allDayFields('2026-12-24', '2026-12-22').endDate).toBe('2026-12-25');
  });

  it('rolls over a month and a leap day', () => {
    expect(allDayFields('2028-02-28', '2028-02-29').endDate).toBe('2028-03-01');
  });

  it('refuses a date that does not exist, rather than guessing', () => {
    expect(() => allDayFields('not-a-date', '2026-12-19')).toThrow(RangeError);
  });
});
