// What one account can do to others or to the server, and series edits that are
// easy to get wrong, through the real HTTP surface and a real database.
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { MailerService } from '../src/mailer/mailer.service';
import { RemindersService } from '../src/reminders/reminders.service';
import { createE2eApp } from './utils/e2e-app';
import { makeAuthCookie } from './utils/auth-cookie';

type Person = { id: string; email: string; cookie: string; calendarId: string };
type Method = 'get' | 'post' | 'patch' | 'delete';

describe('Limits and series edits (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let ana: Person;
  let budi: Person;
  let citra: Person;
  let invited: jest.SpyInstance;

  const person = async (name: string, isDemo = false): Promise<Person> => {
    const email = `${name}@${isDemo ? 'demo.invalid' : 'example.com'}`;
    const user = await prisma.user.create({
      data: { email, name, isDemo, calendars: { create: { name: 'Mine' } } },
      include: { calendars: true },
    });
    const cookie = makeAuthCookie({ userId: user.id, email });
    return { id: user.id, email, cookie, calendarId: user.calendars[0].id };
  };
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
  const NINE = '2027-03-01T09:00:00.000Z'; // a Monday
  const make = (who: Person, body: object = {}, status = 201) =>
    call(
      who,
      'post',
      '/events',
      {
        title: 'Planning',
        startAt: NINE,
        endAt: '2027-03-01T10:00:00.000Z',
        timeZone: 'UTC',
        ...body,
      },
      status,
    );
  const list = (who: Person, to = '2027-04-01T00:00:00.000Z') =>
    call(who, 'get', `/events?from=2027-02-20T00:00:00.000Z&to=${to}`);
  const path = (id: string, at?: string, scope?: string) =>
    `/events/${encodeURIComponent(at ? `${id}@${at}` : id)}${scope ? `?scope=${scope}` : ''}`;
  const starts = (rows: any[]) => rows.map((r) => r.startAt.slice(0, 16));
  const share = async (role: string, to: Person) => {
    const { calendarId } = ana;
    const body = { email: to.email, role };
    await call(ana, 'post', `/calendars/${calendarId}/shares`, body, 201);
    await call(to, 'post', `/calendars/offers/${calendarId}`, {}, 204);
  };

  beforeAll(async () => {
    process.env.INVITES_PER_USER_PER_HOUR = '30';
    app = await createE2eApp();
    prisma = new PrismaClient();
  });
  beforeEach(async () => {
    await prisma.user.deleteMany();
    ana = await person('ana');
    budi = await person('budi');
    citra = await person('citra');
    const mailer = app.get(MailerService);
    invited = jest.spyOn(mailer, 'sendInvitation').mockResolvedValue(true);
    jest.spyOn(mailer, 'sendEventUpdate').mockResolvedValue(true);
    jest.spyOn(mailer, 'sendCancellation').mockResolvedValue(true);
    jest.spyOn(mailer, 'sendBookingConfirmation').mockResolvedValue(true);
    jest.spyOn(mailer, 'sendBookingNotice').mockResolvedValue(true);
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    delete process.env.INVITES_PER_USER_PER_HOUR;
    await prisma.$disconnect();
    await app.close();
  });

  describe('demo accounts', () => {
    it('cannot join a real calendar, nor see a real event they are a guest of', async () => {
      const demo = await person('visitor', true);
      const { calendarId } = ana;
      const body = { email: demo.email, role: 'writer' };
      await call(ana, 'post', `/calendars/${calendarId}/shares`, body, 201);
      await call(demo, 'post', `/calendars/offers/${calendarId}`, {}, 403);
      // Even when the row is there somehow.
      await prisma.calendarShare.updateMany({
        data: { acceptedAt: new Date() },
      });
      const guests = ['stranger@example.com'];
      await make(demo, { calendarId, guests }, 400);

      const ev = await make(ana, {
        guests: [{ email: demo.email, permissions: ['modify', 'invite'] }],
      });
      expect(await list(demo)).toEqual([]);
      await call(demo, 'patch', path(ev.id), { guests }, 403);
      expect(invited.mock.calls.map((c) => c[1])).toEqual([demo.email]);
    });

    it('can have a limited number of events', async () => {
      const demo = await person('visitor', true);
      await prisma.event.createMany({
        data: Array.from({ length: 499 }, () => ({
          calendarId: demo.calendarId,
          title: 'x',
          startAt: NINE,
          endAt: '2027-03-01T10:00:00.000Z',
        })),
      });
      const entry = {
        title: 'y',
        startAt: NINE,
        endAt: '2027-03-01T10:00:00.000Z',
      };
      const res = await call(demo, 'post', '/events/import', {
        events: [entry, entry],
      });
      expect(res).toEqual({ created: 1, skipped: 0, failed: 1 });
      await make(demo, {}, 400);
    });
  });

  describe('guests', () => {
    it('counts people added without an email too', async () => {
      const guests = Array.from({ length: 20 }, (_, i) => `g${i}@example.com`);
      await make(ana, { guests, notifyGuests: false });
      await make(ana, { guests, notifyGuests: false }, 429);
    });

    it('lets a guest pass on no more than they have, on both ways in', async () => {
      const ev = await make(ana, {
        guests: [
          { email: budi.email, permissions: ['invite'] },
          { email: citra.email, permissions: ['modify', 'invite'] },
        ],
      });
      await call(
        budi,
        'post',
        `${path(ev.id)}/invitations`,
        { emails: ['one@example.com'] },
        201,
      );
      await call(citra, 'patch', path(ev.id), {
        guests: [
          {
            email: 'two@example.com',
            permissions: ['modify', 'invite', 'seeGuests'],
          },
          { email: budi.email, permissions: ['modify'] },
        ],
      });
      const [mine] = await list(ana);
      const rights = Object.fromEntries(
        mine.attendees.map((a: any) => [a.email, a.permissions]),
      );
      expect(rights).toEqual({
        [budi.email]: ['invite'],
        [citra.email]: ['modify', 'invite'],
        'one@example.com': ['invite'],
        'two@example.com': ['invite'],
      });
    });

    it('does not ask somebody again who said no', async () => {
      const ev = await make(ana, { guests: [budi.email] });
      await call(budi, 'delete', path(ev.id));
      invited.mockClear();
      await call(
        ana,
        'post',
        `${path(ev.id)}/invitations`,
        { emails: [budi.email] },
        201,
      );
      expect(invited).not.toHaveBeenCalled();
      expect(await list(budi)).toEqual([]);
    });
  });

  describe('calendars shared with someone', () => {
    it('a writer cannot take an event away, set reminders for the owner, or import tasks', async () => {
      await share('writer', budi);
      const ev = await make(ana);
      await call(
        budi,
        'patch',
        path(ev.id),
        { calendarId: budi.calendarId },
        403,
      );
      const notifications = [
        { id: 'n', method: 'email', amount: 5, unit: 'minutes' },
      ];
      const { calendarId } = ana;
      const made = await make(budi, { calendarId, notifications });
      const row = await prisma.event.findUniqueOrThrow({
        where: { id: made.id },
      });
      expect(row.notifications).toBeNull();
      const task = { kind: 'task', title: 't', startAt: NINE, calendarId };
      const res = await call(budi, 'post', '/events/import', {
        events: [{ ...task, endAt: '2027-03-01T10:00:00.000Z' }],
      });
      expect(res.created).toBe(0);
    });

    it('free/busy blocks say nothing about series or edits', async () => {
      await share('freeBusy', budi);
      const ev = await make(ana, { recurrenceRule: 'FREQ=DAILY;COUNT=2' });
      const rows = await list(budi);
      expect(rows).toHaveLength(2);
      expect(JSON.stringify(rows)).not.toContain(ev.id);
      expect(rows[0]).toMatchObject({
        title: 'Busy',
        recurringEventId: null,
        originalStartAt: null,
      });
    });
  });

  describe('booking pages', () => {
    const DAY = 864e5;
    const day = new Date(Math.floor(Date.now() / DAY) * DAY + 5 * DAY);
    const at = (h: number) => new Date(day.getTime() + h * 36e5).toISOString();
    const hours = [{ start: '09:00', end: '17:00' }];
    const page = () =>
      call(
        ana,
        'post',
        '/booking-pages',
        {
          title: 'Call',
          durationMin: 60,
          timeZone: 'UTC',
          availability: Object.fromEntries(
            [0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), hours]),
          ),
        },
        201,
      );
    const slots = (slug: string, from = at(0), to = at(24)) =>
      call(null, 'get', `/booking/${slug}/slots?from=${from}&to=${to}`);

    it('are not blocked by invitations nobody answered', async () => {
      const { slug } = await page();
      const ev = await make(budi, {
        startAt: at(9),
        endAt: at(17),
        guests: [ana.email],
      });
      expect(await slots(slug)).toHaveLength(8);
      await call(ana, 'post', `${path(ev.id)}/rsvp`, { rsvp: 'accepted' });
      expect(await slots(slug)).toEqual([]);
    });

    it('answer at once for years nobody can book', async () => {
      const { slug } = await page();
      await prisma.event.createMany({
        data: Array.from({ length: 50 }, () => ({
          calendarId: ana.calendarId,
          title: 'x',
          startAt: '1900-01-01T09:00:00Z',
          endAt: '1900-01-01T10:00:00Z',
          recurrenceRule: 'FREQ=DAILY;COUNT=2;BYMONTH=2;BYMONTHDAY=30',
        })),
      });
      const began = Date.now();
      const far = ['9999-11-01T00:00:00Z', '9999-11-20T00:00:00Z'];
      expect(await slots(slug, far[0], far[1])).toEqual([]);
      expect(Date.now() - began).toBeLessThan(1000);
    });

    it('take many visitors at once without stalling, and failures cost nothing', async () => {
      const { slug } = await page();
      const book = (start: string, i: number) =>
        request(app.getHttpServer())
          .post(`/v1/booking/${slug}`)
          .send({ name: 'V', email: `v${i}@example.com`, start });
      const began = Date.now();
      const all = await Promise.all(
        Array.from({ length: 25 }, (_, i) => book(at(9), i)),
      );
      expect(Date.now() - began).toBeLessThan(5000);
      expect(all.filter((r) => r.status === 201)).toHaveLength(1);
      for (let i = 0; i < 6; i += 1) await book(at(9), 99).expect(409);
      await book(at(10), 99).expect(201);
      await request(app.getHttpServer())
        .post(`/v1/booking/${slug}`)
        .send({ name: 'V', email: '"a b"@example.com', start: at(11) })
        .expect(400);
    });

    it('are only freed by the person who booked', async () => {
      const { slug } = await page();
      await request(app.getHttpServer())
        .post(`/v1/booking/${slug}`)
        .send({ name: 'Citra', email: citra.email, start: at(9) })
        .expect(201);
      const { id } = await prisma.event.findFirstOrThrow({
        where: { bookedBy: citra.email },
      });
      await call(ana, 'patch', path(id), { guests: [budi.email] });
      await call(budi, 'post', `${path(id)}/rsvp`, { rsvp: 'declined' });
      expect(await slots(slug)).not.toContain(at(9));
    });
  });

  describe('find a time', () => {
    it('does not count the event being planned', async () => {
      const ev = await make(ana);
      const ask = (body: object) =>
        call(ana, 'post', '/freebusy', {
          emails: [ana.email],
          from: '2027-03-01T00:00:00.000Z',
          to: '2027-03-02T00:00:00.000Z',
          ...body,
        });
      expect((await ask({}))[0].busy).toHaveLength(1);
      expect((await ask({ excludeEventId: ev.id }))[0].busy).toEqual([]);
    });
  });

  describe('import', () => {
    it('leaves out only the entries it cannot take', async () => {
      const ok = {
        title: 'ok',
        startAt: NINE,
        endAt: '2027-03-01T10:00:00.000Z',
      };
      const res = await call(ana, 'post', '/events/import', {
        events: [
          ok,
          { ...ok, startAt: '1604-03-01T00:00:00.000Z' },
          { ...ok, recurrenceRule: 'FREQ=HOURLY' },
          { ...ok, ownerId: budi.id },
        ],
      });
      expect(res).toEqual({ created: 1, skipped: 0, failed: 3 });
    });

    it('keeps deleted dates of an all-day series deleted, in any zone', async () => {
      await call(ana, 'post', '/events/import', {
        events: [
          {
            title: 'Off',
            allDay: true,
            startDate: '2027-03-01',
            endDate: '2027-03-02',
            startAt: '2027-02-28T17:00:00.000Z',
            endAt: '2027-03-01T17:00:00.000Z',
            timeZone: 'Asia/Jakarta',
            recurrenceRule: 'FREQ=DAILY;COUNT=4',
            exdates: ['2027-03-03T00:00:00.000Z'],
          },
        ],
      });
      const days = (await list(ana)).map((e: any) => e.startDate.slice(0, 10));
      expect(days).toEqual(['2027-03-01', '2027-03-02', '2027-03-04']);
    });
  });

  describe('series', () => {
    const daily = (body: object = {}) =>
      make(ana, { recurrenceRule: 'FREQ=DAILY;COUNT=10', ...body });
    const on = (day: string, time = '09:00') =>
      `2027-03-${day}T${time}:00.000Z`;

    it('keep their end date when split', async () => {
      const ev = await daily({
        recurrenceRule: 'FREQ=DAILY;UNTIL=20270306T235959Z',
      });
      await call(ana, 'patch', path(ev.id, on('04'), 'following'), {
        title: 'New',
      });
      const rows = await list(ana);
      expect(rows.map((r: any) => r.title)).toEqual([
        ...Array(3).fill('Planning'),
        ...Array(3).fill('New'),
      ]);
    });

    it('include the last day in zones east of UTC', async () => {
      await daily({
        startAt: on('01', '11:00'), // 18:00 in Jakarta
        endAt: on('01', '12:00'),
        timeZone: 'Asia/Jakarta',
        recurrenceRule: 'FREQ=DAILY;UNTIL=20270303T165959Z',
      });
      expect(await list(ana)).toHaveLength(3);
    });

    it('stay cut off when what is left moves to an earlier time', async () => {
      const ev = await daily();
      await call(ana, 'delete', path(ev.id, on('04'), 'following'));
      await call(ana, 'patch', path(ev.id, on('01'), 'all'), {
        startAt: on('01', '07:00'),
        endAt: on('01', '08:00'),
      });
      expect(starts(await list(ana))).toEqual([
        '2027-03-01T07:00',
        '2027-03-02T07:00',
        '2027-03-03T07:00',
      ]);
    });

    it.each(['all', 'following'])(
      'change the occurrence that was edited too (%s)',
      async (scope) => {
        const ev = await daily({ recurrenceRule: 'FREQ=DAILY;COUNT=3' });
        await call(ana, 'patch', path(ev.id, on('02'), 'this'), {
          title: 'Special',
        });
        await call(ana, 'patch', path(ev.id, on('02'), scope), {
          title: 'New',
        });
        const titles = (await list(ana)).map((r: any) => r.title);
        expect(titles.slice(1)).toEqual(['New', 'New']);
      },
    );

    it('keep the weekday and the deleted dates when the zone changes', async () => {
      const ev = await make(ana, {
        startAt: on('01', '15:00'), // Monday 10:00 in New York
        endAt: on('01', '16:00'),
        timeZone: 'America/New_York',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      });
      // After the clock change there: 14:00 UTC.
      await call(ana, 'delete', path(ev.id, on('15', '14:00'), 'this'));
      await call(ana, 'patch', path(ev.id, on('01', '15:00'), 'all'), {
        startAt: on('01', '01:00'), // Monday 10:00 in Tokyo
        endAt: on('01', '02:00'),
        timeZone: 'Asia/Tokyo',
        recurrenceTimeZone: 'Asia/Tokyo',
      });
      expect(starts(await list(ana))).toEqual([
        '2027-03-01T01:00',
        '2027-03-08T01:00',
        '2027-03-22T01:00',
        '2027-03-29T01:00',
      ]);
    });

    it('keep deleted dates when only the name of the zone changes', async () => {
      const ev = await make(ana, {
        startAt: on('01', '14:00'),
        endAt: on('01', '15:00'),
        timeZone: 'America/New_York',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      });
      await call(ana, 'delete', path(ev.id, on('15', '13:00'), 'this'));
      await call(ana, 'patch', path(ev.id, undefined, 'all'), {
        timeZone: 'Asia/Jakarta',
        recurrenceTimeZone: 'Asia/Jakarta',
      });
      expect(starts(await list(ana))).toEqual([
        '2027-03-01T14:00',
        '2027-03-08T14:00',
        '2027-03-22T14:00',
        '2027-03-29T14:00',
      ]);
    });

    it('say that they repeat, all-day ones too', async () => {
      const ev = await make(ana, {
        allDay: true,
        startDate: '2027-03-01',
        endDate: '2027-03-02',
        recurrenceRule: 'FREQ=YEARLY',
      });
      expect(ev.recurrenceRule).toBe('FREQ=YEARLY');
    });

    it('made from a finished task are done on the first day only', async () => {
      const ev = await make(ana, { kind: 'task', completed: true });
      await call(ana, 'patch', path(ev.id), {
        recurrenceRule: 'FREQ=DAILY;COUNT=3',
      });
      const done = (await list(ana)).map((r: any) => !!r.completedAt);
      expect(done).toEqual([true, false, false]);
    });

    it('do not send a reminder twice after a split', async () => {
      const send = jest
        .spyOn(app.get(MailerService), 'sendReminder')
        .mockResolvedValue(true);
      const ev = await daily({
        notifications: [{ id: 'n', method: 'email', amount: 1, unit: 'days' }],
      });
      const reminders = app.get(RemindersService);
      const now = new Date(on('03', '09:05'));
      await reminders.tick(now); // for the 4th
      const before = send.mock.calls.length;
      expect(before).toBeGreaterThan(0);
      await call(ana, 'patch', path(ev.id, on('04'), 'following'), {
        title: 'New',
      });
      await reminders.tick(now);
      expect(send).toHaveBeenCalledTimes(before);
    });
  });

  it('lists a calendar full of long series without an endless answer', async () => {
    await prisma.event.createMany({
      data: Array.from({ length: 60 }, () => ({
        calendarId: ana.calendarId,
        title: 'x',
        description: 'd'.repeat(8000),
        startAt: '2027-01-01T09:00:00Z',
        endAt: '2027-01-01T10:00:00Z',
        recurrenceRule: 'FREQ=DAILY',
      })),
    });
    const res = await request(app.getHttpServer())
      .get('/v1/events?from=2027-01-01T00:00:00Z&to=2028-01-01T00:00:00Z')
      .set('Cookie', ana.cookie)
      .expect(200);
    expect(res.text.length).toBeLessThan(25_000_000);
    expect(res.body.length).toBeGreaterThan(300);
  });
});
