import { isAvailability, openSlots, type SlotRules } from './availability';

const rules = (over: Partial<SlotRules> = {}): SlotRules => ({
  timeZone: 'America/New_York',
  // Monday 09:00 to 11:00
  availability: { '1': [{ start: '09:00', end: '11:00' }] },
  durationMin: 30,
  bufferMin: 0,
  minNoticeMin: 0,
  maxDaysAhead: 365,
  ...over,
});
const iso = (d: Date[]) => d.map((x) => x.toISOString());
const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe('openSlots', () => {
  const now = day('2027-01-01');

  it('offers the hours on the clock of the owner', () => {
    expect(
      iso(openSlots(rules(), [], day('2027-01-04'), day('2027-01-05'), now)),
    ).toEqual([
      '2027-01-04T14:00:00.000Z',
      '2027-01-04T14:30:00.000Z',
      '2027-01-04T15:00:00.000Z',
      '2027-01-04T15:30:00.000Z',
    ]);
    // After the clocks go forward (March 14, 2027) nine o'clock is 13:00 UTC.
    expect(
      iso(openSlots(rules(), [], day('2027-03-15'), day('2027-03-16'), now))[0],
    ).toBe('2027-03-15T13:00:00.000Z');
  });

  it('leaves out busy times and the break around them', () => {
    const busy = [
      {
        start: new Date('2027-01-04T14:30:00Z'),
        end: new Date('2027-01-04T15:00:00Z'),
      },
    ];
    const window = [day('2027-01-04'), day('2027-01-05'), now] as const;
    expect(iso(openSlots(rules(), busy, ...window))).toEqual([
      '2027-01-04T14:00:00.000Z',
      '2027-01-04T15:00:00.000Z',
      '2027-01-04T15:30:00.000Z',
    ]);
    expect(iso(openSlots(rules({ bufferMin: 15 }), busy, ...window))).toEqual([
      '2027-01-04T15:30:00.000Z',
    ]);
  });

  it('respects the shortest notice and the furthest day', () => {
    const at = new Date('2027-01-04T14:10:00Z');
    const window = [day('2027-01-04'), day('2027-01-12'), at] as const;
    expect(
      iso(
        openSlots(rules({ minNoticeMin: 60, maxDaysAhead: 5 }), [], ...window),
      ),
    ).toEqual(['2027-01-04T15:30:00.000Z']);
  });
});

describe('isAvailability', () => {
  it.each([
    [{ '1': [{ start: '09:00', end: '24:00' }] }, true],
    [{}, true],
    [{ '7': [] }, false],
    [{ '1': [{ start: '10:00', end: '09:00' }] }, false],
    [{ '1': [{ start: '9:00', end: '10:00' }] }, false],
    [{ '1': [{ start: '09:00', end: '10:00', x: 1 }] }, false],
    [{ '1': Array(6).fill({ start: '09:00', end: '10:00' }) }, false],
    [[], false],
    [null, false],
    ['x', false],
  ])('%j is %s', (value, ok) => {
    expect(isAvailability(value)).toBe(ok);
  });
});
