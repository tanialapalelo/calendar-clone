import { RRule } from 'rrule';
import { walkRule } from './walk';

/** Small repeatable generator, so a failure can be reproduced. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

describe('walkRule', () => {
  it('finds the same dates as the rrule library, for thousands of rules', () => {
    const rnd = random(20261225);
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const some = <T>(make: () => T, max: number) => [
      ...new Set(Array.from({ length: int(1, max) }, make)),
    ];
    let compared = 0;
    let withDates = 0;
    for (let n = 0; n < 4000; n += 1) {
      const freq = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'][int(0, 3)];
      const parts = [`FREQ=${freq}`];
      if (rnd() < 0.5) parts.push(`INTERVAL=${int(1, 5)}`);
      if (rnd() < 0.3) parts.push(`WKST=${DAYS[int(0, 6)]}`);
      if (rnd() < 0.5) {
        const nth = (freq === 'MONTHLY' || freq === 'YEARLY') && rnd() < 0.5;
        const day = () =>
          `${nth ? [1, 2, 3, 4, 5, -1, -2][int(0, 6)] : ''}${DAYS[int(0, 6)]}`;
        parts.push(`BYDAY=${some(day, 3).join(',')}`);
      }
      if (freq !== 'WEEKLY' && rnd() < 0.35) {
        const day = () => (rnd() < 0.2 ? -int(1, 5) : int(1, 31));
        parts.push(`BYMONTHDAY=${some(day, 3).join(',')}`);
      }
      if (rnd() < 0.25)
        parts.push(`BYMONTH=${some(() => int(1, 12), 3).join(',')}`);
      if (parts.some((p) => p.startsWith('BYDAY')) && rnd() < 0.2)
        parts.push(`BYSETPOS=${[1, 2, -1][int(0, 2)]}`);
      const start = new Date(2024, int(0, 11), int(1, 28), int(0, 23), 30);
      const end = rnd();
      if (end < 0.3) parts.push(`COUNT=${int(1, 40)}`);
      else if (end < 0.5)
        parts.push(
          `UNTIL=2026${String(int(1, 12)).padStart(2, '0')}15T120000Z`,
        );

      const rule = parts.join(';');
      const from = new Date(2024 + int(0, 3), int(0, 11), int(1, 28));
      const to = new Date(from.getTime() + int(1, 500) * 86_400_000);
      const opts = RRule.parseString(rule);
      opts.dtstart = start;
      // The library walks to the year 9999 unless something matches later on.
      if (!opts.until || opts.until > to) opts.until = to;
      const wanted = new RRule(opts).between(from, to, true);
      const got = walkRule(rule, start, from, to, 5000);
      if (String(got.map(Number)) !== String(wanted.map(Number)))
        throw new Error(
          `${rule} from ${start.toISOString()}, window ${from.toISOString()} to ${to.toISOString()}:\n` +
            `${got.map((d) => d.toISOString()).join()}\n` +
            `${wanted.map((d) => d.toISOString()).join()}`,
        );
      compared += 1;
      if (wanted.length > 0) withDates += 1;
    }
    expect(compared).toBe(4000);
    expect(withDates).toBeGreaterThan(2000);
  }, 60_000);

  it.each([
    'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30',
    'FREQ=DAILY;INTERVAL=7;BYDAY=TU',
    'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30',
    'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=5',
  ])('gives up quickly on %s', (rule) => {
    const t = Date.now();
    const found = walkRule(
      rule,
      new Date(1900, 0, 1),
      new Date(2199, 0, 1),
      new Date(2200, 0, 1),
      2000,
    );
    expect(found).toEqual([]);
    expect(Date.now() - t).toBeLessThan(500);
  });
});
