import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportEventsToICS, importEventsFromICS, parseICS } from './ical';

const savedTz = process.env.TZ;
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const wrap = (...vevents: string[][]) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    ...vevents.flatMap((v) => ['BEGIN:VEVENT', ...v, 'END:VEVENT']),
    'END:VCALENDAR',
  ].join('\r\n');

const ev = (over: Partial<CalendarEvent>): CalendarEvent =>
  ({
    id: 'e1',
    title: 'Event',
    start: '',
    end: '',
    allDay: false,
    color: '#0B57D0',
    ...over,
  }) as CalendarEvent;

describe('export', () => {
  describe('west of UTC', () => {
    beforeAll(() => {
      process.env.TZ = 'America/Los_Angeles';
    });

    it('writes an all-day event on its own dates, not the day before', () => {
      const ics = exportEventsToICS([
        ev({
          allDay: true,
          startDate: '2026-12-25',
          endDate: '2026-12-26',
          start: '2026-12-25T00:00:00.000Z',
          end: '2026-12-26T00:00:00.000Z',
        }),
      ]);
      expect(ics).toContain('DTSTART;VALUE=DATE:20261225');
      expect(ics).toContain('DTEND;VALUE=DATE:20261226');
    });

    it('falls back to the UTC date when an all-day event carries no dates', () => {
      const ics = exportEventsToICS([
        ev({ allDay: true, start: '2026-12-25T00:00:00.000Z', end: '2026-12-26T00:00:00.000Z' }),
      ]);
      expect(ics).toContain('DTSTART;VALUE=DATE:20261225');
    });
  });

  it('stamps every event, as the format requires', () => {
    const ics = exportEventsToICS(
      [ev({ start: '2027-01-05T15:00:00.000Z', end: '2027-01-05T16:00:00.000Z' })],
      new Date('2026-12-19T01:02:03.000Z'),
    );
    expect(ics).toContain('DTSTAMP:20261219T010203Z');
  });

  it('writes a recurring event in its own zone, so its times hold across a clock change', () => {
    const ics = exportEventsToICS([
      ev({
        start: '2027-01-05T15:00:00.000Z',
        end: '2027-01-05T16:00:00.000Z',
        recurrence: 'FREQ=WEEKLY;BYDAY=TU',
        timeZone: 'America/New_York',
      }),
    ]);
    expect(ics).toContain('DTSTART;TZID=America/New_York:20270105T100000');
    expect(ics).toContain('DTEND;TZID=America/New_York:20270105T110000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU');
  });

  it('does not split a character when it folds a long line', () => {
    const title = 'Party '.repeat(20) + '🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉 end';
    const ics = exportEventsToICS([
      ev({ title, start: '2027-01-05T15:00:00.000Z', end: '2027-01-05T16:00:00.000Z' }),
    ]);
    for (const line of ics.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(importEventsFromICS(ics)[0]!.title).toBe(title);
  });
});

describe('import', () => {
  it('reads a time in a named zone as that zone, not as UTC', () => {
    const [e] = importEventsFromICS(
      wrap([
        'SUMMARY:Call',
        'DTSTART;TZID=America/New_York:20270105T100000',
        'DTEND;TZID=America/New_York:20270105T110000',
      ]),
    );
    expect(e!.start).toBe('2027-01-05T15:00:00.000Z');
    expect(e!.end).toBe('2027-01-05T16:00:00.000Z');
    expect(e!.timeZone).toBe('America/New_York');
  });

  it('accepts a quoted zone name', () => {
    const [e] = importEventsFromICS(
      wrap([
        'SUMMARY:Call',
        'DTSTART;TZID="Asia/Jakarta":20261222T093000',
        'DTEND;TZID="Asia/Jakarta":20261222T103000',
      ]),
    );
    expect(e!.start).toBe('2026-12-22T02:30:00.000Z');
  });

  it("reads a floating time (no zone, no Z) as the importer's local time", () => {
    process.env.TZ = 'Asia/Jakarta';
    const [e] = importEventsFromICS(
      wrap(['SUMMARY:Lunch', 'DTSTART:20261222T120000', 'DTEND:20261222T130000']),
    );
    expect(e!.start).toBe('2026-12-22T05:00:00.000Z');
  });

  it('reads a Z time as UTC', () => {
    const [e] = importEventsFromICS(
      wrap(['SUMMARY:Z', 'DTSTART:20261222T120000Z', 'DTEND:20261222T130000Z']),
    );
    expect(e!.start).toBe('2026-12-22T12:00:00.000Z');
  });

  it('gives an all-day event with no end a one-day length', () => {
    const [e] = importEventsFromICS(wrap(['SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261225']));
    expect(e!.allDay).toBe(true);
    expect(e!.startDate).toBe('2026-12-25');
    expect(e!.endDate).toBe('2026-12-26');
    expect(e!.end).toBe('2026-12-26T00:00:00.000Z');
  });

  it('keeps the dates of a multi-day all-day event, end exclusive', () => {
    const [e] = importEventsFromICS(
      wrap(['SUMMARY:Trip', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261227']),
    );
    expect([e!.startDate, e!.endDate]).toEqual(['2026-12-24', '2026-12-27']);
  });

  it.each([
    ['PT1H30M', '2026-12-22T13:30:00.000Z'],
    ['PT45M', '2026-12-22T12:45:00.000Z'],
    ['P1DT2H', '2026-12-23T14:00:00.000Z'],
    ['P1W', '2026-12-29T12:00:00.000Z'],
  ])('uses DURATION %s for the end', (duration, end) => {
    const [e] = importEventsFromICS(
      wrap(['SUMMARY:D', 'DTSTART:20261222T120000Z', `DURATION:${duration}`]),
    );
    expect(e!.end).toBe(end);
  });

  it('gives a timed event with no end an hour, since the app needs a length', () => {
    const [e] = importEventsFromICS(wrap(['SUMMARY:Open', 'DTSTART:20261222T120000Z']));
    expect(e!.end).toBe('2026-12-22T13:00:00.000Z');
  });

  it('uses a DURATION in days for an all-day event', () => {
    const [e] = importEventsFromICS(
      wrap(['SUMMARY:Camp', 'DTSTART;VALUE=DATE:20261224', 'DURATION:P3D']),
    );
    expect(e!.endDate).toBe('2026-12-27');
  });

  it('decodes escapes in one pass: \\n is a new line, \\\\n is a backslash and an n', () => {
    const [e] = importEventsFromICS(
      wrap([
        'SUMMARY:A\\, B\; C',
        'DESCRIPTION:Line1\\nLine2 and C:\\\\new',
        'DTSTART:20261222T120000Z',
        'DTEND:20261222T130000Z',
      ]),
    );
    expect(e!.title).toBe('A, B; C');
    expect(e!.description).toBe('Line1\nLine2 and C:\\new');
  });

  it('counts the events it cannot use instead of dropping them silently', () => {
    const { events, skipped } = parseICS(
      wrap(
        ['SUMMARY:Good', 'DTSTART:20261222T120000Z', 'DTEND:20261222T130000Z'],
        ['SUMMARY:No start'],
        ['SUMMARY:Bad date', 'DTSTART:not-a-date'],
      ),
    );
    expect(events).toHaveLength(1);
    expect(skipped).toBe(2);
  });

  it('keeps a recurrence rule', () => {
    const [e] = importEventsFromICS(
      wrap([
        'SUMMARY:W',
        'DTSTART:20261222T120000Z',
        'DTEND:20261222T130000Z',
        'RRULE:FREQ=WEEKLY;COUNT=4',
      ]),
    );
    expect(e!.recurrence).toBe('FREQ=WEEKLY;COUNT=4');
  });
});

describe('round trip', () => {
  it('brings back what was exported: timed, all-day and recurring', () => {
    process.env.TZ = 'America/Los_Angeles';
    const events = [
      ev({
        id: 'a',
        title: 'Timed',
        start: '2027-01-05T15:00:00.000Z',
        end: '2027-01-05T16:00:00.000Z',
      }),
      ev({
        id: 'b',
        title: 'Day',
        allDay: true,
        startDate: '2026-12-25',
        endDate: '2026-12-27',
        start: '2026-12-25T00:00:00.000Z',
        end: '2026-12-27T00:00:00.000Z',
      }),
      ev({
        id: 'c',
        title: 'Weekly',
        start: '2027-01-05T15:00:00.000Z',
        end: '2027-01-05T16:00:00.000Z',
        recurrence: 'FREQ=WEEKLY;BYDAY=TU',
        timeZone: 'America/New_York',
      }),
    ];
    const back = importEventsFromICS(exportEventsToICS(events));
    expect(back.map((e) => [e.title, e.start, e.end, e.allDay, e.recurrence ?? null])).toEqual([
      ['Timed', '2027-01-05T15:00:00.000Z', '2027-01-05T16:00:00.000Z', false, null],
      ['Day', '2026-12-25T00:00:00.000Z', '2026-12-27T00:00:00.000Z', true, null],
      [
        'Weekly',
        '2027-01-05T15:00:00.000Z',
        '2027-01-05T16:00:00.000Z',
        false,
        'FREQ=WEEKLY;BYDAY=TU',
      ],
    ]);
  });
});

describe('import of changed occurrences', () => {
  const series = [
    'UID:s1',
    'SUMMARY:Standup',
    'DTSTART:20270104T090000Z',
    'DTEND:20270104T093000Z',
    'RRULE:FREQ=DAILY',
  ];

  it('leaves out removed, moved and cancelled occurrences', () => {
    const { events } = parseICS(
      wrap(
        [...series, 'EXDATE:20270105T090000Z,20270106T090000Z'],
        [
          'UID:s1',
          'RECURRENCE-ID:20270107T090000Z',
          'SUMMARY:Standup, later',
          'DTSTART:20270107T110000Z',
          'DTEND:20270107T113000Z',
        ],
        [
          'UID:s1',
          'RECURRENCE-ID:20270108T090000Z',
          'STATUS:CANCELLED',
          'DTSTART:20270108T090000Z',
          'DTEND:20270108T093000Z',
        ],
      ),
    );
    expect(events).toHaveLength(2);
    expect(events[0]!.exdates).toEqual([
      '2027-01-05T09:00:00.000Z',
      '2027-01-06T09:00:00.000Z',
      '2027-01-07T09:00:00.000Z',
      '2027-01-08T09:00:00.000Z',
    ]);
    // Its own id, so importing the file twice adds neither of them again.
    expect(events[1]!.icalUid).not.toBe(events[0]!.icalUid);
  });

  it('does not take the text of an alarm for the text of the event', () => {
    const { events } = parseICS(
      wrap([...series, 'BEGIN:VALARM', 'DESCRIPTION:Reminder', 'END:VALARM']),
    );
    expect(events[0]!.description).toBeUndefined();
  });

  it('still reads the events after one with an unfinished alarm', () => {
    const { events } = parseICS(
      wrap([...series, 'BEGIN:VALARM'], ['UID:s2', 'SUMMARY:Next', 'DTSTART:20270104T100000Z']),
    );
    expect(events.map((e) => e.title)).toEqual(['Standup', 'Next']);
  });
});
