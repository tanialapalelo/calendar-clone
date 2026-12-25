import { isTimeZone, localFieldsInZone, zonedWallTimeToUtc } from './zoned-time';

// Minimal iCalendar export/import helpers for the local CalendarEvent model.

const DAY_MS = 86_400_000;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function escapeICalText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * Reverse of escapeICalText, in one pass. Replacing one escape at a time turns
 * the text "C:\\new" (a backslash, then "new") into a line break.
 */
function unescapeICalText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_m, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

const encoder = new TextEncoder();

/** Folds at 75 octets (not characters), never in the middle of a character. */
function foldICalLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  // Continuation lines start with a space, which counts toward their 75.
  let limit = 75;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > limit) {
      out.push(current);
      current = '';
      bytes = 0;
      limit = 74;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n ');
}

function toICalDateTimeUTC(d: Date): string {
  // "2026-01-24T00:00:00.000Z" -> "20260124T000000Z"
  return d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
}

function toICalLocal(d: Date, tz: string): string {
  const f = localFieldsInZone(d, tz);
  return `${pad(f.y, 4)}${pad(f.m + 1)}${pad(f.d)}T${pad(f.hh)}${pad(f.mm)}${pad(f.ss)}`;
}

/** The date an all-day event is on, as YYYYMMDD: its own date, else the UTC date of its instant. */
function allDayDigits(date: string | undefined, instantIso: string): string {
  const ymd = date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : instantIso.slice(0, 10);
  return ymd.replace(/-/g, '');
}

export function exportEventsToICS(events: CalendarEvent[], now: Date = new Date()): string {
  const stamp = toICalDateTimeUTC(now);
  const lines: string[] = [];
  lines.push('BEGIN:VCALENDAR');
  lines.push('VERSION:2.0');
  lines.push('PRODID:-//calendar-clone//EN');

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(foldICalLine(`UID:${ev.id}`));
    lines.push(`DTSTAMP:${stamp}`);

    if (ev.title) lines.push(foldICalLine(`SUMMARY:${escapeICalText(ev.title)}`));
    if (ev.description) lines.push(foldICalLine(`DESCRIPTION:${escapeICalText(ev.description)}`));
    if (ev.location) lines.push(foldICalLine(`LOCATION:${escapeICalText(String(ev.location))}`));
    if (ev.color) lines.push(foldICalLine(`X-COLOR:${escapeICalText(ev.color)}`));

    if (ev.allDay) {
      // Date-only values: no time zone involved, so use the event's own dates.
      lines.push(`DTSTART;VALUE=DATE:${allDayDigits(ev.startDate, ev.start)}`);
      lines.push(`DTEND;VALUE=DATE:${allDayDigits(ev.endDate, ev.end)}`);
    } else {
      const start = new Date(ev.start);
      const end = new Date(ev.end);
      if (ev.recurrence && isTimeZone(ev.timeZone)) {
        // A repeating event written in UTC would move by an hour after a clock change.
        lines.push(`DTSTART;TZID=${ev.timeZone}:${toICalLocal(start, ev.timeZone)}`);
        lines.push(`DTEND;TZID=${ev.timeZone}:${toICalLocal(end, ev.timeZone)}`);
      } else {
        lines.push(`DTSTART:${toICalDateTimeUTC(start)}`);
        lines.push(`DTEND:${toICalDateTimeUTC(end)}`);
      }
    }

    if (ev.recurrence) {
      const rule = ev.recurrence.startsWith('RRULE:')
        ? ev.recurrence.slice('RRULE:'.length)
        : ev.recurrence;
      lines.push(foldICalLine(`RRULE:${rule}`));
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

type ParsedTime = { date: Date; allDay: boolean; tz?: string };

/** "DTSTART;TZID=America/New_York;VALUE=DATE-TIME" -> { TZID: "America/New_York", ... } */
function paramsOf(prop: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of prop.split(';').slice(1)) {
    const eq = part.indexOf('=');
    if (eq > 0) out[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return out;
}

/** An all-day date is held as a UTC midnight, like everywhere else in the app. */
function parseICalTime(prop: string, value: string): ParsedTime | null {
  const v = value.trim();
  const params = paramsOf(prop);
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];

  if (m[4] === undefined || params.VALUE === 'DATE') {
    return { date: new Date(Date.UTC(y, mo, d)), allDay: true };
  }
  const [hh, mm, ss] = [Number(m[4]), Number(m[5]), Number(m[6])];
  let date: Date;
  let tz: string | undefined;
  if (m[7] === 'Z') {
    date = new Date(Date.UTC(y, mo, d, hh, mm, ss));
  } else if (isTimeZone(params.TZID)) {
    tz = params.TZID;
    date = zonedWallTimeToUtc(y, mo, d, hh, mm, ss, tz);
  } else {
    // Floating time (or a zone name we do not know, such as a Windows one):
    // the importer's own local time, as the format defines floating.
    date = new Date(y, mo, d, hh, mm, ss);
  }
  return Number.isNaN(date.getTime()) ? null : { date, allDay: false, tz };
}

/** "P1DT2H30M", "PT45M", "P1W" -> milliseconds; null when it is not a duration. */
function parseICalDuration(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value.trim(),
  );
  if (!m) return null;
  const n = (s: string | undefined) => (s ? Number(s) : 0);
  const ms =
    n(m[2]) * 7 * DAY_MS +
    n(m[3]) * DAY_MS +
    n(m[4]) * 3_600_000 +
    n(m[5]) * 60_000 +
    n(m[6]) * 1000;
  return m[1] === '-' ? -ms : ms;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

type Draft = {
  id?: string;
  exdates?: string[];
  /** Set on a single changed occurrence of a series. */
  occurrence?: string;
  cancelled?: boolean;
  title?: string;
  description?: string;
  location?: string;
  color?: string;
  recurrence?: string;
  start?: ParsedTime;
  end?: ParsedTime;
  durationMs?: number;
  invalid?: boolean;
};

function finish(d: Draft): CalendarEvent | null {
  if (!d.start || d.invalid) return null;
  const { date: start, allDay, tz } = d.start;

  let end: Date;
  if (d.end && d.end.date.getTime() > start.getTime()) end = d.end.date;
  else if (d.durationMs !== undefined && d.durationMs > 0)
    end = new Date(start.getTime() + d.durationMs);
  // No usable end: an all-day event lasts a day; a timed one gets an hour, since
  // the app needs a length.
  else end = new Date(start.getTime() + (allDay ? DAY_MS : 3_600_000));

  const event = {
    id: d.id ?? crypto.randomUUID(),
    // Fall back to 'Untitled' so the API's @MinLength(1) validation doesn't reject it
    title: d.title?.trim() || 'Untitled',
    start: start.toISOString(),
    end: end.toISOString(),
    allDay,
    description: d.description,
    location: d.location,
    recurrence: d.recurrence ?? null,
    color: d.color ?? '#0B57D0',
    ownColor: d.color ?? null,
    icalUid: d.id && (d.occurrence ? `${d.id}/${d.occurrence}` : d.id),
    exdates: d.exdates,
  } as CalendarEvent;
  if (allDay) {
    event.startDate = ymd(start);
    event.endDate = ymd(end);
  }
  if (tz) event.timeZone = tz;
  return event;
}

/** Parses the events in an .ics file, and counts the ones it could not use. */
export function parseICS(ics: string): { events: CalendarEvent[]; skipped: number } {
  const events: CalendarEvent[] = [];
  let skipped = 0;
  // Handle all line-ending styles: CRLF (RFC5545/Windows), LF (Unix), bare CR (old Mac).
  // \r\n must be tested before \r so it's consumed as a unit.
  const lines = ics.split(/\r\n|\r|\n/);

  const unfolded: string[] = [];
  for (const line of lines) {
    if (!line) continue;
    if (/^[ \t]/.test(line) && unfolded.length) {
      // RFC 5545 line folding: continuation line starts with SPACE or TAB
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }

  let current: Draft | null = null;
  // Parts inside an event (alarms) have descriptions of their own.
  let nested = 0;
  // Occurrences that were moved or cancelled on their own leave their series.
  const replaced: { uid: string; at: string }[] = [];

  for (const raw of unfolded) {
    if (raw === 'BEGIN:VEVENT') {
      current = {};
      nested = 0;
      continue;
    }
    if (current && raw !== 'END:VEVENT' && /^(BEGIN|END):/.test(raw)) {
      nested += raw.startsWith('BEGIN') ? 1 : -1;
      continue;
    }
    if (nested > 0 && raw !== 'END:VEVENT') continue;
    if (raw === 'END:VEVENT') {
      if (current?.id && current.occurrence)
        replaced.push({ uid: current.id, at: current.occurrence });
      if (current?.cancelled) {
        current = null;
        continue;
      }
      const event = current ? finish(current) : null;
      if (event) events.push(event);
      else skipped++;
      current = null;
      continue;
    }
    if (!current) continue;

    const idx = raw.indexOf(':');
    if (idx === -1) continue;
    const prop = raw.slice(0, idx);
    const name = prop.split(';')[0]!.toUpperCase();
    const value = raw.slice(idx + 1);

    switch (name) {
      case 'UID':
        current.id = value.trim();
        break;
      case 'SUMMARY':
        current.title = unescapeICalText(value);
        break;
      case 'DESCRIPTION':
        current.description = unescapeICalText(value);
        break;
      case 'LOCATION':
        current.location = unescapeICalText(value);
        break;
      case 'X-COLOR':
        if (/^#[0-9a-f]{6}$/i.test(value.trim())) current.color = value.trim();
        break;
      case 'EXDATE':
        for (const one of value.split(',')) {
          const t = parseICalTime(prop, one);
          if (t) (current.exdates ??= []).push(t.date.toISOString());
        }
        break;
      case 'RECURRENCE-ID':
        current.occurrence = parseICalTime(prop, value)?.date.toISOString();
        break;
      case 'STATUS':
        current.cancelled = value.trim().toUpperCase() === 'CANCELLED';
        break;
      case 'RRULE':
        current.recurrence = value;
        break;
      case 'DTSTART': {
        const t = parseICalTime(prop, value);
        if (t) current.start = t;
        else current.invalid = true;
        break;
      }
      case 'DTEND': {
        const t = parseICalTime(prop, value);
        if (t) current.end = t;
        break;
      }
      case 'DURATION': {
        const ms = parseICalDuration(value);
        if (ms !== null) current.durationMs = ms;
        break;
      }
    }
  }

  for (const { uid, at } of replaced) {
    const series = events.find((e) => e.icalUid === uid && e.recurrence);
    if (series) series.exdates = [...(series.exdates ?? []), at];
  }
  return { events, skipped };
}

export function importEventsFromICS(ics: string): CalendarEvent[] {
  return parseICS(ics).events;
}
