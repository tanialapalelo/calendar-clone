import { buildIcs, foldLine, type IcsSource, vtimezone } from './ical';

const source = (event: object = {}, exceptions: object[] = []): IcsSource =>
  ({
    event: {
      id: 'e1',
      title: 'Standup',
      description: null,
      location: null,
      allDay: false,
      startAt: new Date('2027-01-04T14:00:00Z'),
      endAt: new Date('2027-01-04T14:30:00Z'),
      startDate: null,
      endDate: null,
      timeZone: 'America/New_York',
      recurrenceTimeZone: null,
      recurrenceRule: null,
      meetingUrl: null,
      busyStatus: null,
      visibility: null,
      sequence: 2,
      updatedAt: new Date('2027-01-01T00:00:00Z'),
      calendar: { owner: { email: 'o@example.com', name: 'O' } },
      ...event,
    },
    exceptions,
  }) as unknown as IcsSource;

describe('buildIcs', () => {
  it('writes a repeating event on the clock of its zone', () => {
    const ics = buildIcs([source({ recurrenceRule: 'FREQ=WEEKLY' })]);
    expect(ics).toContain('DTSTART;TZID=America/New_York:20270104T090000\r\n');
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:America/New_York\r\n');
    expect(ics).toContain('RRULE:FREQ=WEEKLY\r\n');
  });

  it('cannot be made to carry extra properties', () => {
    const ics = buildIcs(
      [
        source({
          title: 'A\r\nATTENDEE:mailto:x@example.com',
          location: 'B\nEND:VEVENT',
          recurrenceRule: 'FREQ=DAILY\r\nX-EVIL:1',
          meetingUrl: 'https://example.com/a\r\nX-EVIL:1',
        }),
      ],
      { name: 'C\r\nX-EVIL:1' },
    );
    const lines = ics.split('\r\n');
    expect(lines.filter((l) => /^(X-EVIL|ATTENDEE)/.test(l))).toEqual([]);
    expect(lines.filter((l) => l === 'END:VEVENT')).toHaveLength(1);
  });

  it('leaves out changes to dates the series no longer has', () => {
    const change = (day: string) => ({
      originalStartAt: new Date(`2027-01-${day}T14:00:00Z`),
      title: `Changed ${day}`,
    });
    const ics = buildIcs([
      source({ recurrenceRule: 'FREQ=DAILY;UNTIL=20270107T045959Z' }, [
        change('05'),
        change('08'),
      ]),
    ]);
    expect(ics).toContain('Changed 05');
    expect(ics).not.toContain('Changed 08');
  });

  it('gives a changed all-day occurrence a whole day, however long it is', () => {
    const ics = buildIcs([
      source(
        {
          allDay: true,
          startAt: new Date('2027-11-01T04:00:00Z'),
          endAt: new Date('2027-11-02T04:00:00Z'),
          startDate: new Date('2027-11-01'),
          endDate: new Date('2027-11-02'),
          recurrenceRule: 'FREQ=DAILY',
        },
        // The clocks go back: 25 hours.
        [{ originalStartAt: new Date('2027-11-07T04:00:00Z'), title: 'x' }],
      ),
    ]);
    expect(ics).toContain('DTSTART;VALUE=DATE:20271107');
    expect(ics).toContain('DTEND;VALUE=DATE:20271108');
  });

  it('names only the guest a copy is for', () => {
    const ics = buildIcs([source()], {
      method: 'CANCEL',
      attendee: 'g@example.com',
    });
    expect(ics).toContain('METHOD:CANCEL');
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics.match(/ATTENDEE/g)).toHaveLength(1);
    expect(buildIcs([source()])).not.toMatch(/ATTENDEE|ORGANIZER|METHOD/);
  });

  it('folds long lines without breaking a character', () => {
    const folded = foldLine('SUMMARY:' + 'é😀'.repeat(60));
    for (const l of folded.split('\r\n'))
      expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe('SUMMARY:' + 'é😀'.repeat(60));
  });
});

describe('vtimezone', () => {
  it('lists the clock changes of a zone', () => {
    const lines = vtimezone('America/New_York', 2027);
    expect(lines).toContain('DTSTART:20270314T020000');
    expect(lines).toContain('DTSTART:20271107T020000');
    expect(vtimezone('Asia/Jakarta', 2027).join()).not.toContain('DAYLIGHT');
  });
});
