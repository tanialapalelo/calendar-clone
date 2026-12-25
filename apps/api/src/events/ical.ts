import { addDays } from 'date-fns';
import { htmlToText } from '../common/security/html-to-text';
import type { EventRow, ExceptionRow } from './event-select';
import { icsParam, icsText } from './ics-text';
import {
  dateOnlyFromInstantInTz,
  toLocalNaiveInTz,
} from './recurrence/date-utils';
import { isOccurrenceOf } from './recurrence/expand';

/** Writes RFC 5545 calendars: invitations, updates, cancellations and feeds. */

export type IcsSource = { event: EventRow; exceptions: ExceptionRow[] };

export type IcsOptions = {
  /** REQUEST and CANCEL are for guests; a feed or an export has no method. */
  method?: 'REQUEST' | 'CANCEL';
  name?: string;
  /** The one guest this copy is for. Guests never see each other here. */
  attendee?: string;
  now?: Date;
};

const p2 = (n: number) => String(n).padStart(2, '0');

/** 20270104T090000Z */
export function icsUtc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
}

/** The wall-clock reading of a naive date: 20270104T090000 */
function icsNaive(d: Date): string {
  return (
    `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}` +
    `T${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`
  );
}

/** A date column (UTC midnight): 20270104 */
function icsDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

/** Lines longer than 75 octets must be folded, without splitting a character. */
export function foldLine(line: string): string {
  if (Buffer.byteLength(line) <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const bytes = Buffer.byteLength(ch);
    // Continuation lines start with a space, which counts too.
    const room = parts.length === 0 ? 75 : 74;
    if (size + bytes > room) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function offsetLabel(ms: number): string {
  const total = Math.round(Math.abs(ms) / 60_000);
  return `${ms < 0 ? '-' : '+'}${p2(Math.floor(total / 60))}${p2(total % 60)}`;
}

const DAY = 86_400_000;
const zoneCache = new Map<string, string[]>();

/**
 * A VTIMEZONE for a zone, listing each daylight-saving change from a year
 * before `aroundYear` to ten years after. Apps that know the zone by name
 * ignore it; the others need it to place a repeating event.
 */
export function vtimezone(tz: string, aroundYear: number): string[] {
  const key = `${tz}|${aroundYear}`;
  const cached = zoneCache.get(key);
  if (cached) return cached;

  const from = Date.UTC(aroundYear - 1, 0, 1);
  const to = Date.UTC(aroundYear + 10, 0, 1);
  // Not the library's getTimezoneOffset: it takes the moment for a wall-clock
  // time in `tz`, which is hours off around a change.
  const at = (t: number) => {
    const n = toLocalNaiveInTz(new Date(t), tz);
    return (
      Date.UTC(
        n.getFullYear(),
        n.getMonth(),
        n.getDate(),
        n.getHours(),
        n.getMinutes(),
      ) - t
    );
  };
  const first = at(from);
  const changes: { t: number; before: number; after: number }[] = [];
  // No zone changes twice within a week, so weekly steps find every change.
  for (let t = from; t < to; t += 7 * DAY) {
    const before = at(t);
    const after = at(t + 7 * DAY);
    if (before === after) continue;
    let lo = t;
    let hi = t + 7 * DAY;
    while (hi - lo > 60_000) {
      const mid = Math.floor((lo + hi) / 2 / 60_000) * 60_000;
      if (mid <= lo) break;
      if (at(mid) === before) lo = mid;
      else hi = mid;
    }
    changes.push({ t: hi, before, after });
  }
  const standard = Math.min(first, ...changes.map((c) => c.after));
  const block = (start: string, before: number, after: number) => {
    const kind = after > standard ? 'DAYLIGHT' : 'STANDARD';
    return [
      `BEGIN:${kind}`,
      `DTSTART:${start}`,
      `TZOFFSETFROM:${offsetLabel(before)}`,
      `TZOFFSETTO:${offsetLabel(after)}`,
      `END:${kind}`,
    ];
  };
  const out = [
    'BEGIN:VTIMEZONE',
    `TZID:${tz}`,
    ...block('19700101T000000', first, first),
    ...changes.flatMap((c) =>
      block(
        icsUtc(new Date(c.t + c.before)).replace('Z', ''),
        c.before,
        c.after,
      ),
    ),
    'END:VTIMEZONE',
  ];
  if (zoneCache.size > 500) zoneCache.clear();
  zoneCache.set(key, out);
  return out;
}

/** UNTIL has to be a date for all-day series and UTC for timed ones. */
function ruleFor(rule: string, allDay: boolean): string {
  // One line only, whatever was stored: a rule must not add its own properties.
  const oneLine = rule.split(/[\r\n]/)[0];
  return oneLine.replace(
    /UNTIL=(\d{8})(T\d{6})?Z?/i,
    (_m, d: string, t?: string) =>
      allDay ? `UNTIL=${d}` : `UNTIL=${d}${t ?? 'T235959'}Z`,
  );
}

export function icsUid(eventId: string): string {
  return `${eventId}@calendar-clone`;
}

function eventLines(
  { event: ev, exceptions }: IcsSource,
  opts: IcsOptions,
  zones: Map<string, number>,
): string[] {
  const now = opts.now ?? new Date();
  const tz = ev.recurrenceTimeZone ?? ev.timeZone ?? 'UTC';
  const recurring = !!ev.recurrenceRule;
  const useZone = recurring && !ev.allDay && tz !== 'UTC';
  if (useZone) {
    const year = ev.startAt.getUTCFullYear();
    zones.set(tz, Math.min(zones.get(tz) ?? year, year));
  }

  /** A property holding a moment, in the form this series uses. */
  const moment = (
    name: string,
    at: Date,
    allDay: boolean,
    date?: Date | null,
  ) =>
    allDay
      ? `${name};VALUE=DATE:${icsDate(date ?? dateOnlyFromInstantInTz(at, tz))}`
      : useZone
        ? `${name};TZID=${tz}:${icsNaive(toLocalNaiveInTz(at, tz))}`
        : `${name}:${icsUtc(at)}`;

  const organizer = icsParam(ev.calendar.owner.name ?? '');
  const common = (v: {
    title: string;
    description: string | null;
    location: string | null;
    meetingUrl: string | null;
    busyStatus: string | null;
    visibility: string | null;
  }): (string | null)[] => {
    const description = [
      v.description ? htmlToText(v.description) : '',
      v.meetingUrl ? `Join: ${v.meetingUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return [
      `SUMMARY:${icsText(v.title)}`,
      description ? `DESCRIPTION:${icsText(description)}` : null,
      v.location ? `LOCATION:${icsText(v.location)}` : null,
      v.meetingUrl && /^https?:\/\/[^\s]+$/.test(v.meetingUrl)
        ? `URL:${v.meetingUrl}`
        : null,
      v.busyStatus === 'free' ? 'TRANSP:TRANSPARENT' : 'TRANSP:OPAQUE',
      v.visibility === 'private' ? 'CLASS:PRIVATE' : null,
      `SEQUENCE:${ev.sequence}`,
      `STATUS:${opts.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
      ...(opts.method
        ? [
            `ORGANIZER${organizer ? `;CN=${organizer}` : ''}:mailto:${ev.calendar.owner.email}`,
            opts.attendee ? `ATTENDEE;RSVP=TRUE:mailto:${opts.attendee}` : null,
          ]
        : []),
    ];
  };
  const head = [
    `UID:${icsUid(ev.id)}`,
    `DTSTAMP:${icsUtc(now)}`,
    `LAST-MODIFIED:${icsUtc(ev.updatedAt)}`,
  ];

  const cancelled = exceptions.filter((x) => x.cancelled);
  const master = [
    'BEGIN:VEVENT',
    ...head,
    moment('DTSTART', ev.startAt, ev.allDay, ev.startDate),
    moment('DTEND', ev.endAt, ev.allDay, ev.endDate),
    recurring ? `RRULE:${ruleFor(ev.recurrenceRule!, ev.allDay)}` : null,
    ...(recurring
      ? cancelled.map((x) => moment('EXDATE', x.originalStartAt, ev.allDay))
      : []),
    ...common(ev),
    'END:VEVENT',
  ];

  const durationMs = ev.endAt.getTime() - ev.startAt.getTime();
  const days = Math.max(1, Math.round(durationMs / 86_400_000));
  const overrides = !recurring
    ? []
    : exceptions
        .filter((x) => !x.cancelled)
        // Changes to dates the series no longer has are kept, but not shown.
        .filter((x) => isOccurrenceOf(ev, x.originalStartAt))
        .flatMap((x) => {
          const allDay = x.allDay ?? ev.allDay;
          const startAt = x.startAt ?? x.originalStartAt;
          const endAt = x.endAt ?? new Date(startAt.getTime() + durationMs);
          // Whole days, because a day can be 23 or 25 hours long.
          const startDate = x.startDate ?? dateOnlyFromInstantInTz(startAt, tz);
          const endDate =
            x.endDate ?? (x.endAt ? null : addDays(startDate, days));
          return [
            'BEGIN:VEVENT',
            ...head,
            moment('RECURRENCE-ID', x.originalStartAt, ev.allDay),
            moment('DTSTART', startAt, allDay, startDate),
            moment('DTEND', endAt, allDay, endDate),
            ...common({
              title: x.title ?? ev.title,
              description: x.description ?? ev.description,
              location: x.location ?? ev.location,
              meetingUrl:
                x.meetingUrl === '' ? null : (x.meetingUrl ?? ev.meetingUrl),
              busyStatus: x.busyStatus ?? ev.busyStatus,
              visibility: x.visibility ?? ev.visibility,
            }),
            'END:VEVENT',
          ];
        });

  return [...master, ...overrides].filter((l): l is string => l !== null);
}

export function buildIcs(sources: IcsSource[], opts: IcsOptions = {}): string {
  const zones = new Map<string, number>();
  const body = sources.flatMap((s) => eventLines(s, opts, zones));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//calendar-clone//EN',
    'CALSCALE:GREGORIAN',
    ...(opts.method ? [`METHOD:${opts.method}`] : []),
    ...(opts.name ? [`X-WR-CALNAME:${icsText(opts.name)}`] : []),
    ...[...zones].flatMap(([tz, year]) => vtimezone(tz, year)),
    ...body,
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
