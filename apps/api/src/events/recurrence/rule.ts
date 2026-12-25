import { addMilliseconds } from 'date-fns';
import { walkRule } from './walk';

/** Normalize a user-provided RRULE into the bare rule body (no DTSTART, no leading RRULE:). */
export function normalizeRuleOnly(
  rule: string | null | undefined,
): string | null {
  if (!rule) return null;
  const trimmed = rule.trim();
  if (!trimmed) return null;

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim());
  const rruleLine = lines.find((l) => l.toUpperCase().startsWith('RRULE:'));
  const candidate = rruleLine ?? trimmed;

  return candidate.toUpperCase().startsWith('RRULE:')
    ? candidate.slice('RRULE:'.length)
    : candidate;
}

/** True when the rule produces exactly this naive start (COUNT and UNTIL included). */
export function isRuleOccurrence(
  ruleOnly: string,
  dtstartNaive: Date,
  naive: Date,
): boolean {
  return walkRule(ruleOnly, dtstartNaive, naive, naive, 1).length > 0;
}

/**
 * How many occurrences the rule produces strictly before `beforeNaive`.
 * Used to work out how much of a COUNT is left when a series is split.
 */
export function occurrencesBefore(
  ruleOnly: string,
  dtstartNaive: Date,
  beforeNaive: Date,
  max = 50_000,
): number {
  const stop = addMilliseconds(beforeNaive, -1);
  if (stop < dtstartNaive) return 0;
  return walkRule(ruleOnly, dtstartNaive, dtstartNaive, stop, max).length;
}

/** Occurrences in [fromNaive, toNaive), capped at `max`. */
export function occurrencesBetween(args: {
  ruleOnly: string;
  dtstartNaive: Date;
  fromNaive: Date;
  toNaive: Date;
  max: number;
}): Date[] {
  const { ruleOnly, dtstartNaive, fromNaive, toNaive, max } = args;
  const last = addMilliseconds(toNaive, -1);
  if (last < dtstartNaive || last < fromNaive) return [];
  return walkRule(ruleOnly, dtstartNaive, fromNaive, last, max);
}

/**
 * The rule for the part of a series that starts at `splitNaive`. A COUNT
 * counts the whole series, so the new part gets only what is left of it;
 * copying the rule unchanged would add the occurrences already used by the
 * earlier part (3 used of COUNT=10 must leave COUNT=7, not 10).
 */
export function ruleAfterSplit(
  ruleOnly: string,
  masterStartNaive: Date,
  splitNaive: Date,
): string {
  const count = /(^|;)COUNT=(\d+)/i.exec(ruleOnly);
  if (!count) return ruleOnly;
  const used = occurrencesBefore(ruleOnly, masterStartNaive, splitNaive);
  const left = Math.max(1, Number(count[2]) - used);
  return ruleOnly.replace(/(^|;)COUNT=\d+/i, `$1COUNT=${left}`);
}

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/**
 * The rule after the whole series moved by some days: a weekly series on
 * Tuesday dragged to Wednesday repeats on Wednesday. Only the parts that
 * describe the first day are changed; a rule with several month days is left
 * alone because there is no single right answer.
 */
export function shiftRuleDays(
  ruleOnly: string,
  oldStart: Date,
  newStart: Date,
): string {
  const days = Math.round(
    (Date.UTC(newStart.getFullYear(), newStart.getMonth(), newStart.getDate()) -
      Date.UTC(
        oldStart.getFullYear(),
        oldStart.getMonth(),
        oldStart.getDate(),
      )) /
      86_400_000,
  );
  if (days === 0) return ruleOnly;
  const weekday = (name: string) =>
    DAYS[(((DAYS.indexOf(name) + days) % 7) + 7) % 7];
  return ruleOnly
    .split(';')
    .map((part) => {
      const [key, value = ''] = part.split('=');
      const values = value.toUpperCase().split(',');
      switch (key.toUpperCase()) {
        case 'BYDAY': {
          if (values.every((v) => DAYS.includes(v)))
            return `BYDAY=${values.map(weekday).join(',')}`;
          const nth = /^(-?\d+)(SU|MO|TU|WE|TH|FR|SA)$/.exec(values[0]);
          if (values.length !== 1 || !nth) return part;
          // "Last" stays last while it is true. Not every month has a fifth
          // one, so the fifth is the last too.
          const inMonth = new Date(
            newStart.getFullYear(),
            newStart.getMonth() + 1,
            0,
          ).getDate();
          const n = Math.ceil(newStart.getDate() / 7);
          const isLast = newStart.getDate() > inMonth - 7;
          const position = n === 5 || (nth[1] === '-1' && isLast) ? -1 : n;
          return `BYDAY=${position}${DAYS[newStart.getDay()]}`;
        }
        case 'BYMONTHDAY':
          return value === String(oldStart.getDate())
            ? `BYMONTHDAY=${newStart.getDate()}`
            : part;
        case 'BYMONTH':
          return value === String(oldStart.getMonth() + 1)
            ? `BYMONTH=${newStart.getMonth() + 1}`
            : part;
        default:
          return part;
      }
    })
    .join(';');
}
