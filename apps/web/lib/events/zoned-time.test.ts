import { describe, expect, it } from 'vitest';
import { isTimeZone, localFieldsInZone, zonedWallTimeToUtc } from './zoned-time';

describe('zonedWallTimeToUtc', () => {
  it('converts a wall-clock time in a zone to the UTC instant', () => {
    // New York is UTC-5 in winter, UTC-4 in summer.
    expect(zonedWallTimeToUtc(2027, 0, 5, 10, 0, 0, 'America/New_York').toISOString()).toBe(
      '2027-01-05T15:00:00.000Z',
    );
    expect(zonedWallTimeToUtc(2027, 6, 5, 10, 0, 0, 'America/New_York').toISOString()).toBe(
      '2027-07-05T14:00:00.000Z',
    );
    expect(zonedWallTimeToUtc(2026, 11, 22, 9, 30, 0, 'Asia/Jakarta').toISOString()).toBe(
      '2026-12-22T02:30:00.000Z',
    );
  });

  it('is correct on either side of a clock change', () => {
    // US spring forward 2027-03-14 02:00 -> 03:00.
    expect(zonedWallTimeToUtc(2027, 2, 14, 1, 30, 0, 'America/New_York').toISOString()).toBe(
      '2027-03-14T06:30:00.000Z',
    );
    expect(zonedWallTimeToUtc(2027, 2, 14, 3, 30, 0, 'America/New_York').toISOString()).toBe(
      '2027-03-14T07:30:00.000Z',
    );
  });

  it('gives a real instant for a time that does not exist (inside the gap)', () => {
    const d = zonedWallTimeToUtc(2027, 2, 14, 2, 30, 0, 'America/New_York');
    expect(Number.isNaN(d.getTime())).toBe(false);
  });
});

describe('localFieldsInZone', () => {
  it('is the inverse: the wall-clock fields an instant has in a zone', () => {
    expect(localFieldsInZone(new Date('2027-01-05T15:00:00.000Z'), 'America/New_York')).toEqual({
      y: 2027,
      m: 0,
      d: 5,
      hh: 10,
      mm: 0,
      ss: 0,
    });
  });

  it('reads midnight as 00, not 24', () => {
    expect(localFieldsInZone(new Date('2027-01-05T05:00:00.000Z'), 'America/New_York').hh).toBe(0);
  });
});

describe('isTimeZone', () => {
  it('accepts IANA names and rejects anything else', () => {
    expect(isTimeZone('Europe/Berlin')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Eastern Standard Time')).toBe(false);
    expect(isTimeZone('')).toBe(false);
    expect(isTimeZone(undefined)).toBe(false);
  });
});
