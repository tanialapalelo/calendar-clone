import { ruleAfterSplit, shiftRuleDays } from './rule';

const day = (iso: string) => new Date(`${iso}T09:00:00`);

describe('shiftRuleDays for the nth weekday of a month', () => {
  it.each([
    // Not every month has a fifth Friday, so the fifth means the last.
    ['4TH', '2027-01-28', '2027-01-29', '-1FR'],
    ['-1FR', '2027-01-29', '2027-01-22', '4FR'],
    ['-1FR', '2027-01-29', '2027-01-28', '-1TH'],
    ['1MO', '2027-03-01', '2027-03-09', '2TU'],
  ])('%s from %s to %s is %s', (from, before, after, to) => {
    expect(
      shiftRuleDays(`FREQ=MONTHLY;BYDAY=${from}`, day(before), day(after)),
    ).toBe(`FREQ=MONTHLY;BYDAY=${to}`);
  });
});

describe('ruleAfterSplit', () => {
  it('keeps an end date, and only what is left of a count', () => {
    const [from, at] = [day('2027-03-01'), day('2027-03-04')];
    const until = 'FREQ=DAILY;UNTIL=20270331T235959Z';
    expect(ruleAfterSplit(until, from, at)).toBe(until);
    expect(ruleAfterSplit('FREQ=DAILY;COUNT=10', from, at)).toBe(
      'FREQ=DAILY;COUNT=7',
    );
  });
});
