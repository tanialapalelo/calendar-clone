// Sharing, guests, tasks, trash, series edits, feeds, free/busy, settings and
// booking pages, through the real HTTP surface and a real database.
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { MailerService } from '../src/mailer/mailer.service';
import { EventsService } from '../src/events/events.service';
import { RemindersService } from '../src/reminders/reminders.service';
import { createE2eApp } from './utils/e2e-app';
import { makeAuthCookie } from './utils/auth-cookie';

type Person = { id: string; email: string; cookie: string; calendarId: string };

describe('Google Calendar parity (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let ana: Person;
  let budi: Person;
  let citra: Person;
  let invited: jest.SpyInstance;
  let updated: jest.SpyInstance;
  let cancelled: jest.SpyInstance;

  const person = async (name: string, isDemo = false): Promise<Person> => {
    const email = isDemo ? `${name}@demo.invalid` : `${name}@example.com`;
    const user = await prisma.user.create({
      data: {
        email,
        name,
        isDemo,
        calendars: { create: { name: 'Personal', color: '#0B57D0' } },
      },
      include: { calendars: true },
    });
    return {
      id: user.id,
      email,
      cookie: makeAuthCookie({ userId: user.id, email }),
      calendarId: user.calendars[0].id,
    };
  };

  beforeAll(async () => {
    process.env.INVITES_PER_USER_PER_HOUR = '1000';
    app = await createE2eApp();
    prisma = new PrismaClient();
  });
  beforeEach(async () => {
    await prisma.user.deleteMany();
    [ana, budi, citra] = [
      await person('ana'),
      await person('budi'),
      await person('citra'),
    ];
    const mailer = app.get(MailerService);
    invited = jest.spyOn(mailer, 'sendInvitation').mockResolvedValue(true);
    updated = jest.spyOn(mailer, 'sendEventUpdate').mockResolvedValue(true);
    cancelled = jest.spyOn(mailer, 'sendCancellation').mockResolvedValue(true);
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    delete process.env.INVITES_PER_USER_PER_HOUR;
    await prisma.$disconnect();
    await app.close();
  });

  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = async (
    who: Person | null,
    method: Method,
    path: string,
    body?: object,
    status = 200,
  ) => {
    let r = request(app.getHttpServer())[method](`/v1${path}`);
    if (who) r = r.set('Cookie', who.cookie);
    const res = await (body ? r.send(body) : r);
    if (res.status !== status)
      throw new Error(
        `${method} ${path}: ${res.status} (wanted ${status}) ${res.text}`,
      );
    return res.body;
  };
  const make = (who: Person, body: object = {}) =>
    call(
      who,
      'post',
      '/events',
      {
        title: 'Planning',
        startAt: '2027-03-01T09:00:00.000Z',
        endAt: '2027-03-01T10:00:00.000Z',
        timeZone: 'UTC',
        ...body,
      },
      201,
    );
  const weekly = (who: Person, body: object = {}) =>
    make(who, { recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO', ...body });
  const list = (
    who: Person,
    from = '2027-03-01T00:00:00.000Z',
    to = '2027-04-01T00:00:00.000Z',
  ) => call(who, 'get', `/events?from=${from}&to=${to}`);
  const path = (id: string, at?: string) =>
    `/events/${encodeURIComponent(at ? `${id}@${at}` : id)}`;
  const share = async (role: string, to = budi) => {
    await call(
      ana,
      'post',
      `/calendars/${ana.calendarId}/shares`,
      { email: to.email, role },
      201,
    );
    await call(to, 'post', `/calendars/offers/${ana.calendarId}`, {}, 204);
  };

  describe('guests', () => {
    it('shows the organizer event itself to a guest, and follows later changes', async () => {
      const ev = await make(ana, { guests: ['Budi@Example.com'] });
      expect(invited).toHaveBeenCalledTimes(1);
      expect(await list(budi)).toMatchObject([
        {
          id: ev.id,
          access: 'guest',
          canEdit: false,
          myRsvp: 'needsAction',
          organizer: { email: ana.email },
        },
      ]);
      await call(ana, 'patch', path(ev.id), {
        title: 'Moved',
        startAt: '2027-03-02T09:00:00.000Z',
        endAt: '2027-03-02T10:00:00.000Z',
      });
      expect(updated).toHaveBeenCalledTimes(1);
      const [seen] = await list(budi);
      expect(seen).toMatchObject({
        title: 'Moved',
        startAt: '2027-03-02T09:00:00.000Z',
      });
      expect(await prisma.event.count()).toBe(1);
    });

    it('shows every occurrence of a series, and an answer counts for all of them', async () => {
      const ev = await weekly(ana, { guests: [budi.email] });
      expect(await list(budi)).toHaveLength(5);
      await call(budi, 'post', `${path(ev.id)}/rsvp`, { rsvp: 'accepted' });
      expect((await list(budi)).map((e: any) => e.myRsvp)).toEqual(
        Array(5).fill('accepted'),
      );
      expect((await list(ana))[0].attendees).toMatchObject([
        { email: budi.email, rsvp: 'accepted' },
      ]);
    });

    it('invites people added in an edit, and uninvites the ones removed', async () => {
      const ev = await make(ana, { guests: [budi.email] });
      await call(ana, 'patch', path(ev.id), { guests: [citra.email] });
      expect(invited).toHaveBeenCalledTimes(2);
      expect(cancelled.mock.calls.map((c) => c[1])).toEqual([budi.email]);
      expect(await list(budi)).toEqual([]);
      expect(await list(citra)).toHaveLength(1);
      // The last guest can be removed too.
      await call(ana, 'patch', path(ev.id), { guests: [] });
      expect(await list(citra)).toEqual([]);
      expect(await prisma.invitation.count()).toBe(0);
    });

    it('does not mail anyone for a change that is not about them, or when told not to', async () => {
      const ev = await make(ana, { guests: [budi.email], notifyGuests: false });
      await call(ana, 'patch', path(ev.id), { color: '#188038' });
      await call(ana, 'patch', path(ev.id), {
        title: 'Quiet',
        notifyGuests: false,
      });
      await call(ana, 'delete', `${path(ev.id)}?notify=false`);
      expect(invited).not.toHaveBeenCalled();
      expect(updated).not.toHaveBeenCalled();
      expect(cancelled).not.toHaveBeenCalled();
    });

    it('enforces what a guest may do', async () => {
      const ev = await make(ana, {
        guests: [
          { email: budi.email, permissions: [] },
          { email: citra.email, permissions: ['modify', 'seeGuests'] },
        ],
        notifications: [
          { id: 'n', method: 'email', amount: 5, unit: 'minutes' },
        ],
      });
      const [forBudi] = await list(budi);
      expect(forBudi.attendees.map((a: any) => a.email)).toEqual([budi.email]);
      expect(forBudi.notifications).toBeNull();
      await call(budi, 'patch', path(ev.id), { title: 'x' }, 403);
      await call(
        budi,
        'post',
        `${path(ev.id)}/invitations`,
        { emails: ['z@example.com'] },
        403,
      );

      // May change the event, but not the organizer's own settings or list.
      await call(citra, 'patch', path(ev.id), {
        title: 'Better',
        guests: [],
        visibility: 'private',
        notifications: [],
      });
      const [mine] = await list(ana);
      expect(mine).toMatchObject({ title: 'Better', visibility: null });
      expect(mine.notifications).toHaveLength(1);
      expect(mine.attendees).toHaveLength(2);
    });

    it('lets a guest remove it from their own calendar only', async () => {
      const ev = await make(ana, { guests: [budi.email] });
      await call(budi, 'delete', path(ev.id));
      expect(await list(budi)).toEqual([]);
      expect((await list(ana))[0].attendees[0].rsvp).toBe('declined');
    });

    it('never shows a demo account event to a real person', async () => {
      const demo = await person('visitor', true);
      await make(demo, { guests: [budi.email] });
      expect(invited).not.toHaveBeenCalled();
      expect(await list(budi)).toEqual([]);
      expect((await list(demo))[0].attendees).toHaveLength(1);
    });

    it('sends the whole series, changes included, as one calendar entry', async () => {
      const ev = await weekly(ana, {
        guests: [budi.email],
        timeZone: 'America/New_York',
        startAt: '2027-03-01T14:00:00.000Z',
        endAt: '2027-03-01T15:00:00.000Z',
        description: '<b>Bring</b> notes &amp; ideas<br>Thanks',
      });
      await call(
        ana,
        'delete',
        `${path(ev.id, '2027-03-08T14:00:00.000Z')}?scope=this`,
      );
      const ics = String(updated.mock.calls[0][3]).replace(/\r\n /g, '');
      expect(ics).toContain('METHOD:REQUEST');
      expect(ics).toContain('DTSTART;TZID=America/New_York:20270301T090000');
      expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO');
      expect(ics).toContain('EXDATE;TZID=America/New_York:20270308T090000');
      expect(ics).toContain('BEGIN:VTIMEZONE');
      expect(ics).toContain('SEQUENCE:1');
      expect(ics).toContain('DESCRIPTION:Bring notes & ideas\\nThanks');
      expect(ics).toContain(`UID:${ev.id}@calendar-clone`);
    });

    it('shows the invitation page details without any address', async () => {
      await make(ana, { guests: [budi.email], location: 'Room 1' });
      const inv = await prisma.invitation.findFirstOrThrow();
      const details = await call(null, 'get', `/invitations/${inv.token}`);
      expect(details).toMatchObject({
        title: 'Planning',
        location: 'Room 1',
        organizer: 'ana',
        rsvp: 'needsAction',
      });
      expect(JSON.stringify(details)).not.toContain('@');
    });
  });

  describe('sharing a calendar', () => {
    it('is only an offer until the other person adds it', async () => {
      await make(ana);
      await call(
        ana,
        'post',
        `/calendars/${ana.calendarId}/shares`,
        { email: budi.email, role: 'reader' },
        201,
      );
      expect(await list(budi)).toEqual([]);
      expect(await call(budi, 'get', '/calendars')).toHaveLength(1);
      expect(await call(budi, 'get', '/calendars/offers')).toMatchObject([
        { id: ana.calendarId, access: 'reader' },
      ]);
      await call(budi, 'post', `/calendars/offers/${ana.calendarId}`, {}, 204);
      expect(await list(budi)).toHaveLength(1);
      expect(await call(budi, 'get', '/calendars')).toMatchObject([
        { access: 'owner' },
        { access: 'reader', owner: { email: ana.email } },
      ]);
      await call(
        budi,
        'delete',
        `/calendars/offers/${ana.calendarId}`,
        undefined,
        204,
      );
      expect(await list(budi)).toEqual([]);
    });

    it('hides everything but the time from "free/busy" people', async () => {
      const ev = await make(ana, {
        title: 'Secret doctor',
        description: 'private things',
        location: 'Clinic',
        guests: [citra.email],
        addMeeting: true,
      });
      await make(ana, { title: 'Holiday note', busyStatus: 'free' });
      await make(ana, { title: 'My task', kind: 'task' });
      await share('freeBusy');
      const seen = await list(budi);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ title: 'Busy', access: 'freeBusy' });
      const text = JSON.stringify(seen);
      for (const secret of [
        'Secret',
        'private things',
        'Clinic',
        'citra',
        'jit.si',
      ])
        expect(text).not.toContain(secret);
      expect(await call(budi, 'get', '/events/search?q=Secret')).toEqual([]);
      expect((await call(budi, 'get', path(ev.id))).title).toBe('Busy');
      await call(budi, 'patch', path(ev.id), { title: 'x' }, 403);
      await call(budi, 'delete', path(ev.id), undefined, 403);
    });

    it('masks private events for readers and does not find them by title', async () => {
      await make(ana, { title: 'Interview', visibility: 'private' });
      await make(ana, { title: 'Open day' });
      await share('reader');
      expect((await list(budi)).map((e: any) => e.title).sort()).toEqual([
        'Busy',
        'Open day',
      ]);
      expect(await call(budi, 'get', '/events/search?q=Interview')).toEqual([]);
      expect(await call(budi, 'get', '/events/search?q=Open')).toHaveLength(1);
      await call(
        budi,
        'post',
        '/events',
        {
          title: 'x',
          startAt: '2027-03-01T09:00:00.000Z',
          endAt: '2027-03-01T10:00:00.000Z',
          calendarId: ana.calendarId,
        },
        400,
      );
    });

    it('lets writers add, change and delete, without touching owner reminders', async () => {
      const ev = await make(ana, {
        notifications: [
          { id: 'n', method: 'email', amount: 5, unit: 'minutes' },
        ],
      });
      await share('writer');
      await make(budi, { title: 'By Budi', calendarId: ana.calendarId });
      await call(budi, 'patch', path(ev.id), {
        title: 'Edited',
        notifications: [],
      });
      const mine = await list(ana);
      expect(mine.map((e: any) => e.title).sort()).toEqual([
        'By Budi',
        'Edited',
      ]);
      expect(
        mine.find((e: any) => e.title === 'Edited').notifications,
      ).toHaveLength(1);
      await call(budi, 'delete', path(ev.id));
      expect(await list(ana)).toHaveLength(1);
      // Writers cannot see or change who it is shared with, nor its address.
      await call(
        budi,
        'get',
        `/calendars/${ana.calendarId}/shares`,
        undefined,
        404,
      );
      await call(
        budi,
        'get',
        `/calendars/${ana.calendarId}/feed`,
        undefined,
        404,
      );
    });

    it('stops access at once when sharing ends', async () => {
      const ev = await make(ana);
      await share('writer');
      const [row] = await call(
        ana,
        'get',
        `/calendars/${ana.calendarId}/shares`,
      );
      await call(
        ana,
        'delete',
        `/calendars/${ana.calendarId}/shares/${row.id}`,
        undefined,
        204,
      );
      expect(await list(budi)).toEqual([]);
      await call(budi, 'patch', path(ev.id), { title: 'x' }, 403);
    });

    it('is refused for demo accounts and for strangers', async () => {
      const demo = await person('visitor', true);
      await call(
        demo,
        'post',
        `/calendars/${demo.calendarId}/shares`,
        { email: budi.email, role: 'reader' },
        403,
      );
      await call(
        budi,
        'post',
        `/calendars/${ana.calendarId}/shares`,
        { email: budi.email, role: 'manager' },
        404,
      );
    });
  });

  describe('trash and undo', () => {
    it('keeps a deleted event for 30 days and can bring it back', async () => {
      const ev = await make(ana, { guests: [budi.email] });
      await call(ana, 'delete', path(ev.id));
      expect(cancelled).toHaveBeenCalledTimes(1);
      expect(await list(ana)).toEqual([]);
      expect(await list(budi)).toEqual([]);
      expect(await call(ana, 'get', '/events/search?q=Planning')).toEqual([]);
      await call(ana, 'get', path(ev.id), undefined, 404);
      await call(ana, 'patch', path(ev.id), { title: 'x' }, 404);
      const inv = await prisma.invitation.findFirstOrThrow();
      await call(null, 'get', `/invitations/${inv.token}`, undefined, 404);

      expect(await call(ana, 'get', '/trash')).toMatchObject([{ id: ev.id }]);
      expect(await call(budi, 'get', '/trash')).toEqual([]);
      await call(budi, 'post', `${path(ev.id)}/restore`, {}, 404);
      await call(ana, 'post', `${path(ev.id)}/restore`, {});
      expect(await list(ana)).toHaveLength(1);

      await call(ana, 'delete', path(ev.id));
      const service = app.get(EventsService);
      expect(await service.purgeExpired()).toBe(0);
      expect(
        await service.purgeExpired(new Date(Date.now() + 31 * 864e5)),
      ).toBe(1);
    });

    it('only deletes for good what is in the trash and mine', async () => {
      const ev = await make(ana);
      await call(ana, 'delete', `/trash/${ev.id}`, undefined, 404);
      await call(ana, 'delete', path(ev.id));
      await call(budi, 'delete', `/trash/${ev.id}`, undefined, 404);
      expect(await call(budi, 'delete', '/trash')).toEqual({ deleted: 0 });
      expect(await call(ana, 'delete', '/trash')).toEqual({ deleted: 1 });
    });

    it('undoes deleting one occurrence', async () => {
      const ev = await weekly(ana);
      const one = path(ev.id, '2027-03-08T09:00:00.000Z');
      await call(ana, 'delete', `${one}?scope=this`);
      expect(await list(ana)).toHaveLength(4);
      await call(ana, 'get', one, undefined, 404);
      await call(ana, 'post', `${one}/restore`, {});
      expect(await list(ana)).toHaveLength(5);
    });
  });

  describe('editing a series', () => {
    const at = (rows: any[]) => rows.map((r) => r.startAt.slice(0, 16));

    it('stops repeating when asked to', async () => {
      const ev = await weekly(ana);
      await call(
        ana,
        'patch',
        `${path(ev.id, '2027-03-08T09:00:00.000Z')}?scope=all`,
        { recurrenceRule: null },
      );
      const rows = await list(ana);
      expect(at(rows)).toEqual(['2027-03-08T09:00']);
      expect(rows[0].recurrenceRule).toBeNull();
    });

    it('moves the whole series to another weekday, with its cancelled dates', async () => {
      const ev = await weekly(ana);
      await call(
        ana,
        'delete',
        `${path(ev.id, '2027-03-15T09:00:00.000Z')}?scope=this`,
      );
      await call(
        ana,
        'patch',
        `${path(ev.id, '2027-03-08T09:00:00.000Z')}?scope=all`,
        {
          startAt: '2027-03-10T11:00:00.000Z',
          endAt: '2027-03-10T12:00:00.000Z',
        },
      );
      expect(at(await list(ana))).toEqual([
        '2027-03-03T11:00',
        '2027-03-10T11:00',
        '2027-03-24T11:00',
        '2027-03-31T11:00',
      ]);
    });

    it('does not move the series when only a title changes on a moved occurrence', async () => {
      const ev = await weekly(ana);
      const one = path(ev.id, '2027-03-08T09:00:00.000Z');
      const moved = {
        startAt: '2027-03-09T15:00:00.000Z',
        endAt: '2027-03-09T16:00:00.000Z',
      };
      await call(ana, 'patch', `${one}?scope=this`, moved);
      await call(ana, 'patch', `${one}?scope=all`, { title: 'New', ...moved });
      const rows = await list(ana);
      expect(at(rows).slice(0, 3)).toEqual([
        '2027-03-01T09:00',
        '2027-03-09T15:00',
        '2027-03-15T09:00',
      ]);
      expect(rows.every((r: any) => r.title === 'New')).toBe(true);
    });

    it('"this and following" keeps guests, meeting and later changes', async () => {
      const ev = await weekly(ana, { guests: [budi.email], addMeeting: true });
      await call(budi, 'post', `${path(ev.id)}/rsvp`, { rsvp: 'accepted' });
      await call(
        ana,
        'delete',
        `${path(ev.id, '2027-03-22T09:00:00.000Z')}?scope=this`,
      );
      await call(
        ana,
        'patch',
        `${path(ev.id, '2027-03-15T09:00:00.000Z')}?scope=following`,
        {
          title: 'Later',
          startAt: '2027-03-15T13:00:00.000Z',
          endAt: '2027-03-15T14:00:00.000Z',
        },
      );
      const rows = await list(budi);
      expect(rows.map((r: any) => [r.title, r.startAt.slice(5, 16)])).toEqual([
        ['Planning', '03-01T09:00'],
        ['Planning', '03-08T09:00'],
        ['Later', '03-15T13:00'],
        ['Later', '03-29T13:00'],
      ]);
      expect(rows[2].myRsvp).toBe('accepted');
      expect(rows[2].meetingUrl).toBe(rows[0].meetingUrl);
      expect(rows[0].meetingUrl).toContain('https://meet.jit.si/');
    });

    it('answers 404 for a date the series does not have', async () => {
      const ev = await weekly(ana);
      const bogus = path(ev.id, '2027-03-09T09:00:00.000Z');
      await call(ana, 'get', bogus, undefined, 404);
      await call(ana, 'patch', `${bogus}?scope=this`, { title: 'x' }, 404);
    });

    it('moves a series to another of my calendars, never to one I cannot write to', async () => {
      const ev = await weekly(ana);
      const cal = await call(ana, 'post', '/calendars', { name: 'Work' }, 201);
      await call(ana, 'patch', path(ev.id), { calendarId: cal.id });
      expect((await list(ana))[0].calendarId).toBe(cal.id);
      await call(
        ana,
        'patch',
        path(ev.id),
        { calendarId: budi.calendarId },
        400,
      );
    });
  });

  describe('input that could stall or trick the calendar', () => {
    it.each([
      'FREQ=DAILY;INTERVAL=0',
      'FREQ=DAILY;BYHOUR=1,2,3;BYMINUTE=1,2,3',
      'FREQ=HOURLY',
      'FREQ=DAILY;X-EVIL=1',
    ])('refuses the rule %s', async (recurrenceRule) => {
      await call(
        ana,
        'post',
        '/events',
        {
          title: 'x',
          startAt: '2027-03-01T09:00:00.000Z',
          endAt: '2027-03-01T10:00:00.000Z',
          recurrenceRule,
        },
        400,
      );
    });

    it('stays fast with a rule that never matches', async () => {
      await make(ana, {
        recurrenceRule: 'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30',
      });
      await make(ana, { recurrenceRule: 'FREQ=DAILY;INTERVAL=7;BYDAY=TU' });
      const t = Date.now();
      expect(await list(ana)).toEqual([]);
      expect(Date.now() - t).toBeLessThan(1000);
    });

    it('refuses windows, dates, colours and reminders that make no sense', async () => {
      await call(
        ana,
        'get',
        '/events?from=9998-01-01T00:00:00Z&to=9998-02-01T00:00:00Z',
        undefined,
        400,
      );
      const base = {
        title: 'x',
        startAt: '2027-03-01T09:00:00.000Z',
        endAt: '2027-03-01T10:00:00.000Z',
      };
      for (const bad of [
        { startAt: '0001-01-01T00:00:00Z' },
        { color: 'url(https://evil.example/x)' },
        {
          notifications: [{ id: 'a', method: 'sms', amount: 1, unit: 'days' }],
        },
        { meetingUrl: 'javascript:alert(1)' },
        { kind: 'secret' },
      ])
        await call(ana, 'post', '/events', { ...base, ...bad }, 400);
    });

    it('treats null for a required field as not sent', async () => {
      const ev = await make(ana, { description: 'old' });
      const res = await call(ana, 'patch', path(ev.id), {
        title: null,
        description: null,
      });
      expect(res).toMatchObject({ title: 'Planning', description: null });
    });
  });

  describe('tasks', () => {
    it('are ticked off, one occurrence at a time when they repeat', async () => {
      const single = await make(ana, { kind: 'task', guests: [budi.email] });
      expect(single).toMatchObject({ kind: 'task', attendees: [] });
      const done = await call(ana, 'patch', path(single.id), {
        completed: true,
      });
      expect(done.completedAt).not.toBeNull();
      await call(ana, 'patch', path(single.id), { completed: false });

      const series = await weekly(ana, { kind: 'task', title: 'Water plants' });
      await call(ana, 'patch', path(series.id), { completed: true }, 400);
      await call(
        ana,
        'patch',
        `${path(series.id, '2027-03-08T09:00:00.000Z')}?scope=this`,
        { completed: true },
      );
      const plants = (await list(ana)).filter(
        (e: any) => e.title === 'Water plants',
      );
      expect(plants.map((e: any) => e.completedAt !== null)).toEqual([
        false,
        true,
        false,
        false,
        false,
      ]);
    });

    it('are never shown to people a calendar is shared with', async () => {
      const task = await make(ana, { kind: 'task', title: 'Buy ring' });
      await share('manager');
      expect(await list(budi)).toEqual([]);
      expect(await call(budi, 'get', '/events/search?q=ring')).toEqual([]);
      await call(budi, 'get', path(task.id), undefined, 404);
      await call(budi, 'patch', path(task.id), { title: 'x' }, 403);
      await call(budi, 'delete', path(task.id), undefined, 403);
    });
  });

  describe('import, export and the secret address', () => {
    it('does not add the same .ics entry twice, and honours EXDATE', async () => {
      const events = [
        {
          title: 'Imported',
          startAt: '2027-03-01T09:00:00.000Z',
          endAt: '2027-03-01T10:00:00.000Z',
          recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
          exdates: ['2027-03-08T09:00:00.000Z'],
          icalUid: 'abc@google.com',
          guests: [budi.email],
        },
      ];
      expect(await call(ana, 'post', '/events/import', { events })).toEqual({
        created: 1,
        skipped: 0,
        failed: 0,
      });
      expect(await call(ana, 'post', '/events/import', { events })).toEqual({
        created: 0,
        skipped: 1,
        failed: 0,
      });
      expect(await list(ana)).toHaveLength(4);
      expect(invited).not.toHaveBeenCalled();
    });

    it('works only while the address is the current one', async () => {
      await make(ana, { title: 'In feed' });
      await make(ana, { title: 'Hidden task', kind: 'task' });
      const feed = `/calendars/${ana.calendarId}/feed`;
      expect(await call(ana, 'get', feed)).toEqual({ url: null });
      const one = (await call(ana, 'post', feed, {}, 201)).url as string;
      const get = (url: string) =>
        request(app.getHttpServer()).get(new URL(url).pathname);
      const res = await get(one).expect(200);
      expect(res.headers['content-type']).toContain('text/calendar');
      expect(res.text).toContain('SUMMARY:In feed');
      expect(res.text).not.toContain('Hidden task');
      const two = (await call(ana, 'post', feed, {}, 201)).url as string;
      await get(one).expect(404);
      await get(two).expect(200);
      await call(ana, 'delete', feed, undefined, 204);
      await get(two).expect(404);
      await call(budi, 'post', feed, {}, 404);
      await call(
        budi,
        'get',
        `/calendars/${ana.calendarId}/export.ics`,
        undefined,
        404,
      );
    });
  });

  describe('find a time', () => {
    const ask = (who: Person, emails: string[]) =>
      call(who, 'post', '/freebusy', {
        emails,
        from: '2027-03-01T00:00:00.000Z',
        to: '2027-03-02T00:00:00.000Z',
      });

    it('answers for me and for people who shared a calendar with me, only', async () => {
      await make(ana, { title: 'Secret' });
      await make(budi, {});
      expect(await ask(budi, [budi.email, ana.email])).toMatchObject([
        { known: true, busy: [{ start: '2027-03-01T09:00:00.000Z' }] },
        { known: false, busy: [] },
      ]);
      // The same answer for someone without an account.
      expect(await ask(budi, ['nobody@example.com'])).toMatchObject([
        { known: false, busy: [] },
      ]);
      await share('freeBusy');
      const [res] = await ask(budi, [ana.email]);
      expect(res).toMatchObject({ known: true });
      expect(JSON.stringify(res)).not.toContain('Secret');
    });
  });

  describe('settings', () => {
    it('returns defaults, keeps changes, and refuses anything unknown', async () => {
      expect(await call(ana, 'get', '/settings')).toMatchObject({
        weekStart: 0,
        timeFormat: '12h',
      });
      await call(ana, 'patch', '/settings', {
        weekStart: 1,
        secondaryTimeZone: 'Asia/Tokyo',
      });
      await call(ana, 'patch', '/settings', { secondaryTimeZone: null });
      expect(await call(ana, 'get', '/settings')).toMatchObject({
        weekStart: 1,
        secondaryTimeZone: null,
      });
      await call(ana, 'patch', '/settings', { weekStart: 3 }, 400);
      await call(ana, 'patch', '/settings', { isAdmin: true }, 400);
      expect((await call(budi, 'get', '/settings')).weekStart).toBe(0);
    });
  });

  describe('reminders for a series', () => {
    it('goes out once for each occurrence, and not for a cancelled one', async () => {
      const send = jest
        .spyOn(app.get(MailerService), 'sendReminder')
        .mockResolvedValue(true);
      const ev = await weekly(ana, {
        notifications: [
          { id: 'n', method: 'email', amount: 10, unit: 'minutes' },
        ],
      });
      await call(
        ana,
        'delete',
        `${path(ev.id, '2027-03-15T09:00:00.000Z')}?scope=this`,
      );
      const reminders = app.get(RemindersService);
      const tick = (iso: string) => reminders.tick(new Date(iso));
      await tick('2027-03-01T08:40:00.000Z'); // too early
      expect(send).toHaveBeenCalledTimes(0);
      await tick('2027-03-01T08:50:00.000Z');
      await tick('2027-03-01T08:51:00.000Z');
      expect(send).toHaveBeenCalledTimes(1);
      await tick('2027-03-08T08:55:00.000Z');
      expect(send).toHaveBeenCalledTimes(2);
      await tick('2027-03-15T08:55:00.000Z');
      expect(send).toHaveBeenCalledTimes(2);
    });
  });

  describe('booking pages', () => {
    const DAY = 864e5;
    // The next Monday at least three days away, at midnight UTC.
    const monday = (() => {
      const d = new Date(Date.now() + 3 * DAY);
      d.setUTCHours(0, 0, 0, 0);
      while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
      return d;
    })();
    const hour = (h: number) =>
      new Date(monday.getTime() + h * 36e5).toISOString();
    const page = (who: Person, body: object = {}) =>
      call(
        who,
        'post',
        '/booking-pages',
        {
          title: 'Intro call',
          durationMin: 60,
          timeZone: 'UTC',
          availability: { '1': [{ start: '09:00', end: '12:00' }] },
          ...body,
        },
        201,
      );
    const slots = (slug: string) =>
      call(
        null,
        'get',
        `/booking/${slug}/slots?from=${hour(0)}&to=${hour(24)}`,
      );
    const visitor = { name: 'Dewi', email: 'dewi@example.com' };

    it('offers free times, takes a booking once, and frees it when cancelled', async () => {
      await make(ana, { startAt: hour(10), endAt: hour(11) });
      const { slug } = await page(ana);
      const confirm = jest
        .spyOn(app.get(MailerService), 'sendBookingConfirmation')
        .mockResolvedValue(true);
      const notice = jest
        .spyOn(app.get(MailerService), 'sendBookingNotice')
        .mockResolvedValue(true);
      expect(await slots(slug)).toEqual([hour(9), hour(11)]);
      expect(await call(null, 'get', `/booking/${slug}`)).toMatchObject({
        title: 'Intro call',
        host: 'ana',
      });

      const book = (start: string) =>
        request(app.getHttpServer())
          .post(`/v1/booking/${slug}`)
          .send({ ...visitor, start, note: '<img src=x onerror=alert(1)>' });
      // Two people at the same moment: exactly one gets it.
      const both = await Promise.all([book(hour(9)), book(hour(9))]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(notice).toHaveBeenCalledTimes(1);
      await book(hour(10)).expect(409); // busy
      await book(hour(13)).expect(409); // outside the hours
      expect(await slots(slug)).toEqual([hour(11)]);

      const booked = await prisma.event.findFirstOrThrow({
        where: { scheduleId: { not: null } },
      });
      expect(booked.title).toBe('Intro call (Dewi)');
      expect(booked.description).not.toContain('<img');

      const inv = await prisma.invitation.findFirstOrThrow({
        where: { eventId: booked.id },
      });
      await call(null, 'post', `/invitations/${inv.token}/rsvp`, {
        rsvp: 'declined',
      });
      expect(await slots(slug)).toEqual([hour(9), hour(11)]);
    });

    it('is closed when switched off, unknown, or owned by a demo account', async () => {
      const mine = await page(ana);
      await call(budi, 'patch', `/booking-pages/${mine.id}`, {}, 404);
      await call(ana, 'patch', `/booking-pages/${mine.id}`, { active: false });
      await call(null, 'get', `/booking/${mine.slug}`, undefined, 404);
      await call(null, 'get', '/booking/nope', undefined, 404);
      const demo = await person('visitor', true);
      const theirs = await page(demo);
      await call(null, 'get', `/booking/${theirs.slug}`, undefined, 404);
    });

    it('refuses hours that make no sense', async () => {
      for (const availability of [
        { '9': [] },
        { '1': [{ start: '12:00', end: '09:00' }] },
        { '1': [{ start: '9am', end: '10am' }] },
        [],
      ])
        await call(
          ana,
          'post',
          '/booking-pages',
          { title: 'x', durationMin: 30, timeZone: 'UTC', availability },
          400,
        );
    });
  });
});
