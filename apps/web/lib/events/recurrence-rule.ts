import { format, parseISO } from 'date-fns';
import { localFieldsInZone, zonedWallTimeToUtc } from './zoned-time';

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NTH = ['', 'first', 'second', 'third', 'fourth', 'fifth'];
const nthName = (n: number) => (n === -1 ? 'last' : (NTH[n] ?? `${n}th`));

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type Rule = {
  freq: Freq;
  interval: number;
  /** "MO", or "3TH" for the third Thursday. */
  byDay: string[];
  byMonthDay: number[];
  /** The last day, "yyyy-MM-dd". */
  until?: string;
  count?: number;
  /** Parts this app has no controls for, kept as they are. */
  other: string[];
};

/** `timeZone` is the event's: its last day is a day there. */
export function parseRule(text: string | null | undefined, timeZone = browserZone()): Rule | null {
  const line = (text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !/^DTSTART/i.test(l))
    .join('')
    .replace(/^RRULE:/i, '');
  if (!line) return null;
  const rule: Rule = { freq: 'DAILY', interval: 1, byDay: [], byMonthDay: [], other: [] };
  let known = false;
  for (const part of line.split(';')) {
    const [name = '', value = ''] = part.split('=');
    switch (name.toUpperCase()) {
      case 'FREQ':
        if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(value.toUpperCase())) return null;
        rule.freq = value.toUpperCase() as Freq;
        known = true;
        break;
      case 'INTERVAL':
        rule.interval = Math.max(1, Number(value) || 1);
        break;
      case 'BYDAY':
        rule.byDay = value.toUpperCase().split(',').filter(Boolean);
        break;
      case 'BYMONTHDAY':
        rule.byMonthDay = value.split(',').map(Number).filter(Boolean);
        break;
      case 'COUNT':
        rule.count = Number(value) || undefined;
        break;
      case 'UNTIL': {
        const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?/.exec(value);
        if (!m) break;
        // The end is stored as the last moment of the day, in UTC. 23:59:59Z is
        // an all-day event's; anything else is that moment on the event's clock.
        const allDay = !m[4] || `${m[4]}${m[5]}${m[6]}` === '235959' || !m[7];
        const day = `${m[1]}-${m[2]}-${m[3]}`;
        if (allDay) rule.until = day;
        else {
          const f = localFieldsInZone(new Date(`${day}T${m[4]}:${m[5]}:${m[6]}Z`), timeZone);
          rule.until = `${f.y}-${String(f.m + 1).padStart(2, '0')}-${String(f.d).padStart(2, '0')}`;
        }
        break;
      }
      default:
        if (part.trim()) rule.other.push(part);
    }
  }
  return known ? rule : null;
}

export function formatRule(rule: Rule, allDay: boolean, timeZone = browserZone()): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.byDay.length > 0) parts.push(`BYDAY=${rule.byDay.join(',')}`);
  if (rule.byMonthDay.length > 0) parts.push(`BYMONTHDAY=${rule.byMonthDay.join(',')}`);
  parts.push(...rule.other);
  if (rule.until) {
    // All-day occurrences are UTC midnights, so their last day ends in UTC.
    const [y, m, d] = rule.until.split('-').map(Number) as [number, number, number];
    const end = zonedWallTimeToUtc(y, m - 1, d, 23, 59, 59, allDay ? 'UTC' : timeZone);
    parts.push(`UNTIL=${end.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`);
  } else if (rule.count) parts.push(`COUNT=${rule.count}`);
  return parts.join(';');
}

type Clock = { allDay: boolean; timeZone: string };

/** The rule after the event got another time zone or became all-day: the last day stays. */
export function moveRuleEnd(text: string | null, from: Clock, to: Clock): string | null {
  if (from.allDay === to.allDay && from.timeZone === to.timeZone) return text;
  const rule = parseRule(text, from.timeZone);
  return rule?.until ? formatRule(rule, to.allDay, to.timeZone) : text;
}

/** Which weekday of its month a date is: 3 for the third Thursday, -1 for a fifth one. */
export function nthWeekday(d: Date): { n: number; code: string } {
  const n = Math.ceil(d.getDate() / 7);
  return { n: n === 5 ? -1 : n, code: DAY_CODES[d.getDay()]! };
}

export type Preset =
  'none' | 'daily' | 'weekly' | 'weekday' | 'monthly' | 'monthlyNth' | 'yearly' | 'custom';

export function presetRule(preset: Preset, d: Date): string | null {
  const { n, code } = nthWeekday(d);
  switch (preset) {
    case 'daily':
      return 'FREQ=DAILY';
    case 'weekly':
      return `FREQ=WEEKLY;BYDAY=${code}`;
    case 'weekday':
      return 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
    case 'monthly':
      return `FREQ=MONTHLY;BYMONTHDAY=${d.getDate()}`;
    case 'monthlyNth':
      return `FREQ=MONTHLY;BYDAY=${n}${code}`;
    case 'yearly':
      return 'FREQ=YEARLY';
    default:
      return null;
  }
}

export function presetOf(text: string | null | undefined, d: Date): Preset {
  if (!text) return 'none';
  const rule = parseRule(text);
  if (!rule) return 'custom';
  if (rule.freq === 'WEEKLY') {
    const order = (c: string) => DAY_CODES.indexOf(c as (typeof DAY_CODES)[number]);
    rule.byDay.sort((a, b) => order(a) - order(b));
  }
  const same = formatRule(rule, false);
  const presets: Preset[] = ['daily', 'weekly', 'weekday', 'monthly', 'monthlyNth', 'yearly'];
  return presets.find((p) => presetRule(p, d) === same) ?? 'custom';
}

const list = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** The rule in words, such as "Every 2 weeks on Monday and Friday, until Mar 1, 2027". */
export function describeRule(text: string | null | undefined, timeZone?: string): string | null {
  const rule = parseRule(text, timeZone);
  if (!rule) return null;
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[rule.freq];
  let out =
    rule.interval > 1
      ? `Every ${rule.interval} ${unit}s`
      : { DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly', YEARLY: 'Annually' }[rule.freq];
  const days = rule.byDay.flatMap((c) => {
    const m = /^(-?\d+)?([A-Z]{2})$/.exec(c);
    const name = m && DAY_NAMES[DAY_CODES.indexOf(m[2] as (typeof DAY_CODES)[number])];
    if (!m || !name) return [];
    return [m[1] ? `the ${nthName(Number(m[1]))} ${name}` : name];
  });
  if (rule.freq === 'WEEKLY' && rule.byDay.join() === 'MO,TU,WE,TH,FR')
    out = rule.interval > 1 ? `${out} on weekdays` : 'Every weekday';
  else if (days.length > 0) out += ` on ${list(days)}`;
  if (rule.byMonthDay.length > 0)
    out += ` on ${rule.byMonthDay.map((n) => (n === -1 ? 'the last day' : `day ${n}`)).join(', ')}`;
  if (rule.until) out += `, until ${format(parseISO(rule.until), 'MMM d, yyyy')}`;
  else if (rule.count) out += `, ${rule.count} ${rule.count === 1 ? 'time' : 'times'}`;
  return out;
}
