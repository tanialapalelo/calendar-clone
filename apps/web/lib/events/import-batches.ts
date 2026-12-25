import { descriptionHtml, htmlText, storedHtml } from './sanitize-html';
import { toEventInput } from '@/lib/api/events';

const MAX_EVENTS = 50;
/** The API takes bodies of up to 100 KB. */
const MAX_BYTES = 80_000;

/** Too long to keep whole: cutting HTML would leave half a tag, so its text is cut. */
function importedDescription(value: string): string {
  const html = storedHtml(descriptionHtml(value));
  return html.length <= 8000 ? html : htmlText(html).slice(0, 8000);
}

/** The events of an .ics file in requests the API accepts. Guests are left out on purpose. */
export function importBatches(events: CalendarEvent[], calendarId?: string): unknown[][] {
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const size = new TextEncoder();
  const batches: unknown[][] = [];
  let batch: unknown[] = [];
  let bytes = 0;
  for (const ev of events) {
    const tz = ev.timeZone ?? browserZone;
    const item = {
      ...toEventInput({ ...ev, guests: undefined, calendarId }),
      title: ev.title.slice(0, 200),
      description: ev.description ? importedDescription(ev.description) : undefined,
      location: ev.location?.slice(0, 500) || undefined,
      timeZone: tz,
      recurrenceTimeZone: tz,
      icalUid: ev.icalUid?.slice(0, 255),
      exdates: ev.exdates,
    };
    const length = size.encode(JSON.stringify(item)).length;
    if (batch.length > 0 && (batch.length >= MAX_EVENTS || bytes + length > MAX_BYTES)) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(item);
    bytes += length;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}
