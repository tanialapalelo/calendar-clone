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

const RULE_PART =
  /^(FREQ|INTERVAL|COUNT|UNTIL|BYDAY|BYMONTHDAY|BYMONTH|BYSETPOS|WKST)=[A-Z0-9,+-]+$/i;

/** Dates outside this range are typing mistakes, and expensive ones to expand. */
export const MIN_YEAR = 1900;
export const MAX_YEAR = 2200;

export function isCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const year = new Date(value).getUTCFullYear();
  return year >= MIN_YEAR && year <= MAX_YEAR;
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
  // One line of known parts. BYHOUR and finer would multiply every day into
  // thousands of occurrences, and the app never offers them.
  const parts = rule.split(';').filter(Boolean);
  if (!parts.every((p) => RULE_PART.test(p))) return false;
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
    if (
      options.interval !== undefined &&
      !(options.interval >= 1 && options.interval <= 999)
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

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

/** Colours end up in style attributes, so only plain hex values are accepted. */
export function isHexColor(value: unknown): boolean {
  return typeof value === 'string' && HEX_COLOR.test(value);
}

const UNITS = ['minutes', 'hours', 'days', 'weeks'];

/** One reminder: { id, method, amount, unit, anchor? } and nothing else. */
export function isNotification(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    Object.keys(v).every((k) =>
      ['id', 'method', 'amount', 'unit', 'anchor'].includes(k),
    ) &&
    typeof v.id === 'string' &&
    v.id.length >= 1 &&
    v.id.length <= 64 &&
    (v.method === 'email' || v.method === 'notification') &&
    Number.isInteger(v.amount) &&
    (v.amount as number) >= 0 &&
    (v.amount as number) <= 40_320 &&
    UNITS.includes(v.unit as string) &&
    (v.anchor === undefined || v.anchor === 'start' || v.anchor === 'end')
  );
}

/** Free-form meeting details, kept small. */
export function isSmallObject(value: unknown): boolean {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    JSON.stringify(value).length <= 2_000
  );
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

export const IsHexColorValue = decorator(
  'isHexColorValue',
  (p) => `${p} must be a hex color such as #039BE5`,
  isHexColor,
);

export const IsNotificationList = decorator(
  'isNotificationList',
  (p) => `${p} must contain valid reminders`,
  (value) => Array.isArray(value) && value.every(isNotification),
);

export const IsSmallObject = decorator(
  'isSmallObject',
  (p) => `${p} must be a small object`,
  isSmallObject,
);

export const IsCalendarDate = decorator(
  'isCalendarDate',
  (p) => `${p} must be a real date between ${MIN_YEAR} and ${MAX_YEAR}`,
  isCalendarDate,
);
