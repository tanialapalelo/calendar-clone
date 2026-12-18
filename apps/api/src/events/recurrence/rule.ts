import { addMilliseconds } from 'date-fns';
import { RRule } from 'rrule';
import { stripUntil } from '../rrule-until';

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

/** Build an RRule anchored to a *floating* DTSTART (timezone applied separately). */
export function buildFloatingRule(ruleOnly: string, dtstartNaive: Date): RRule {
  // Avoid embedding DTSTART in the string and relying on rrulestr's parsing
  // (which interprets floating DTSTART using the process locale). Instead,
  // parse the RRULE into options and set dtstart explicitly using the naive
  // date components so iteration is deterministic regardless of system TZ.
  const opts = RRule.parseString(ruleOnly);
  // Build a naive Date carrying the same Y/M/D/H/M/S fields.
  opts.dtstart = new Date(
    dtstartNaive.getFullYear(),
    dtstartNaive.getMonth(),
    dtstartNaive.getDate(),
    dtstartNaive.getHours(),
    dtstartNaive.getMinutes(),
    dtstartNaive.getSeconds(),
    dtstartNaive.getMilliseconds(),
  );
  return new RRule(opts);
}

/** True when the rule produces exactly this naive start (COUNT and UNTIL included). */
export function isRuleOccurrence(rule: RRule, naive: Date): boolean {
  const next = rule.after(addMilliseconds(naive, -1), false);
  return !!next && next.getTime() === naive.getTime();
}

/**
 * How many occurrences the rule produces strictly before `beforeNaive`.
 * Used to work out how much of a COUNT is left when a series is split.
 */
export function occurrencesBefore(
  rule: RRule,
  beforeNaive: Date,
  max = 50_000,
): number {
  let count = 0;
  let cursor: Date | null = null;
  // The cap keeps a hostile rule (FREQ=SECONDLY with a huge COUNT) cheap.
  while (count < max) {
    const next: Date | null = rule.after(
      cursor ?? addMilliseconds(rule.options.dtstart, -1),
      false,
    );
    if (!next || next.getTime() >= beforeNaive.getTime()) return count;
    count += 1;
    cursor = next;
  }
  return count;
}

/**
 * Walk a rule forward, returning occurrences in [fromNaive, toNaive),
 * capped at `max` to bound CPU/memory for hostile or unbounded rules.
 */
export function generateAfterExclusive(args: {
  rule: RRule;
  fromNaive: Date;
  toNaive: Date;
  max: number;
}): Date[] {
  const { rule, fromNaive, toNaive, max } = args;
  const out: Date[] = [];
  let cursor = addMilliseconds(fromNaive, -1);

  while (out.length < max) {
    const next = rule.after(cursor, false);
    if (!next) break;
    if (next >= toNaive) break;
    if (next.getTime() <= cursor.getTime()) break;
    out.push(next);
    cursor = next;
  }

  return out;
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
  const rule = stripUntil(ruleOnly);
  const count = /(^|;)COUNT=(\d+)/i.exec(rule);
  if (!count) return rule;
  const used = occurrencesBefore(
    buildFloatingRule(rule, masterStartNaive),
    splitNaive,
  );
  const left = Math.max(1, Number(count[2]) - used);
  return rule.replace(/(^|;)COUNT=\d+/i, `$1COUNT=${left}`);
}
