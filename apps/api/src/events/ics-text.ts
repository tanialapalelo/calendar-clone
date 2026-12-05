/**
 * iCalendar (RFC 5545) text escaping. Without it, an event title, location or
 * organizer name containing a line break could add its own properties to the
 * .ics file that guests download.
 */

/** Escapes a TEXT value (SUMMARY, LOCATION, DESCRIPTION). */
export function icsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Makes a value safe inside a parameter such as CN=...: strips what would end it. */
export function icsParam(value: string): string {
  return value
    .replace(/["';:,<>\r\n]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
