import { registerDecorator, type ValidationOptions } from 'class-validator';
import { RRule } from 'rrule';
import { normalizeRuleOnly } from '../recurrence/rule';

/** Longest series a COUNT may describe. Past this, use UNTIL. */
export const MAX_RECURRENCE_COUNT = 50_000;

/** True for a time zone name the runtime can really use (America/New_York, UTC). */
export function isTimeZone(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * True for a recurrence rule the calendar can expand. An empty rule means "no
 * recurrence" and is allowed. Only daily to yearly rules are accepted: they
 * are everything the app offers, and finer ones are a cheap way to make every
 * calendar view expensive.
 */
export function isRecurrenceRule(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const rule = normalizeRuleOnly(value);
  if (rule === null) return true;
  try {
    const options = RRule.parseString(rule);
    new RRule(options);
    if (
      options.freq === undefined ||
      options.freq === null ||
      options.freq > RRule.DAILY
    ) {
      return false;
    }
    if (options.count !== undefined && options.count !== null) {
      return (
        Number.isInteger(options.count) &&
        options.count >= 1 &&
        options.count <= MAX_RECURRENCE_COUNT
      );
    }
    return true;
  } catch {
    return false;
  }
}

/** True for an absolute http(s) address. Blocks javascript:, data: and the like. */
export function isHttpUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function decorator(
  name: string,
  message: (property: string) => string,
  validate: (value: unknown) => boolean,
) {
  return (options?: ValidationOptions) =>
    (target: object, propertyName: string) => {
      registerDecorator({
        name,
        target: target.constructor,
        propertyName,
        options: { message: message(propertyName), ...options },
        validator: { validate },
      });
    };
}

export const IsTimeZone = decorator(
  'isTimeZone',
  (p) => `${p} must be a valid IANA time zone such as America/New_York`,
  isTimeZone,
);

export const IsRecurrenceRule = decorator(
  'isRecurrenceRule',
  (p) =>
    `${p} must be a valid daily, weekly, monthly or yearly rule (COUNT at most ${MAX_RECURRENCE_COUNT})`,
  isRecurrenceRule,
);

export const IsHttpUrl = decorator(
  'isHttpUrl',
  (p) => `${p} must be an http or https address`,
  isHttpUrl,
);
