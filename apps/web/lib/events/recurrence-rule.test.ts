import { describe, expect, it } from 'vitest';
import {
  describeRule,
  formatRule,
  nthWeekday,
  parseRule,
  type Preset,
  presetOf,
  presetRule,
} from './recurrence-rule';

const thursday = new Date(2026, 11, 24, 9, 0); // the fourth Thursday

describe('recurrence rules', () => {
  it('recognises every preset it writes', () => {
    const presets: Preset[] = ['daily', 'weekly', 'weekday', 'monthly', 'monthlyNth', 'yearly'];
    for (const p of presets) expect(presetOf(presetRule(p, thursday), thursday)).toBe(p);
    expect(presetOf(null, thursday)).toBe('none');
    expect(presetOf('FREQ=WEEKLY;BYDAY=FR,MO,TU,WE,TH', thursday)).toBe('weekday');
    expect(presetOf('FREQ=DAILY;COUNT=3', thursday)).toBe('custom');
  });

  it('calls a fifth weekday the last one, since most months have no fifth', () => {
    expect(nthWeekday(thursday)).toEqual({ n: 4, code: 'TH' });
    expect(nthWeekday(new Date(2026, 11, 31))).toEqual({ n: -1, code: 'TH' });
  });

  it('reads back the last day it wrote, in any zone', () => {
    const rule = { ...parseRule('FREQ=DAILY')!, until: '2027-03-01' };
    expect(parseRule(formatRule(rule, false))!.until).toBe('2027-03-01');
    expect(formatRule(rule, true)).toBe('FREQ=DAILY;UNTIL=20270301T235959Z');
    expect(parseRule(formatRule(rule, true))!.until).toBe('2027-03-01');
  });

  it('keeps parts it has no controls for', () => {
    expect(formatRule(parseRule('RRULE:FREQ=MONTHLY;BYSETPOS=2;BYDAY=MO')!, false)).toBe(
      'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=2',
    );
  });

  it('refuses what it cannot repeat', () => {
    expect(parseRule('FREQ=SECONDLY')).toBeNull();
    expect(parseRule('INTERVAL=2')).toBeNull();
    expect(parseRule('')).toBeNull();
  });

  it('says a rule in words', () => {
    expect(describeRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;UNTIL=20270301T235959Z')).toBe(
      'Every 2 weeks on Monday and Friday, until Mar 1, 2027',
    );
    expect(describeRule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')).toBe('Every weekday');
    expect(describeRule('FREQ=MONTHLY;BYDAY=-1TH')).toBe('Monthly on the last Thursday');
    expect(describeRule('FREQ=DAILY;COUNT=1')).toBe('Daily, 1 time');
  });
});
