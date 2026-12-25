// Regression tests for recurring-event edits that used to lose or corrupt data.
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createE2eApp } from './utils/e2e-app';
import { makeAuthCookie } from './utils/auth-cookie';

describe('Recurring event edits (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let cookie: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret';
    process.env.COOKIE_NAME = process.env.COOKIE_NAME ?? 'access_token';
    app = await createE2eApp();
    prisma = new PrismaClient();
  });

  beforeEach(async () => {
    await prisma.event.deleteMany();
    await prisma.calendar.deleteMany();
    await prisma.user.deleteMany();
    const user = await prisma.user.create({
      data: { email: 'rec@example.com', name: 'Rec', googleSub: 'rec-sub' },
    });
    await prisma.calendar.create({
      data: { ownerId: user.id, name: 'Default', color: '#0B57D0' },
    });
    cookie = makeAuthCookie({ userId: user.id, email: user.email });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  const create = async (body: Record<string, unknown>) => {
    const res = await request(app.getHttpServer())
      .post('/v1/events')
      .set('Cookie', cookie)
      .send(body)
      .expect(201);
    return res.body as { id: string };
  };

  const list = async (from: string, to: string) => {
    const res = await request(app.getHttpServer())
      .get('/v1/events')
      .query({ from, to })
      .set('Cookie', cookie)
      .expect(200);
    return res.body as Array<{
      id: string;
      title: string;
      startAt: string;
      endAt: string;
      startDate: string | null;
      endDate: string | null;
    }>;
  };

  const starts = (rows: Array<{ startAt: string }>) =>
    rows.map((r) => new Date(r.startAt).toISOString());

  describe('moved occurrences are listed by where they are, not where they started', () => {
    it('shows an occurrence moved INTO a window whose original date is outside it', async () => {
      const master = await create({
        title: 'Weekly',
        startAt: '2027-01-04T09:00:00.000Z',
        endAt: '2027-01-04T10:00:00.000Z',
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      });
      // Original Jan 11 moves to Sunday Jan 17.
      await request(app.getHttpServer())
        .patch(
          `/v1/events/${encodeURIComponent(`${master.id}@2027-01-11T09:00:00.000Z`)}?scope=this`,
        )
        .set('Cookie', cookie)
        .send({
          startAt: '2027-01-17T09:00:00.000Z',
          endAt: '2027-01-17T10:00:00.000Z',
        })
        .expect(200);

      const week = await list(
        '2027-01-17T00:00:00.000Z',
        '2027-01-24T00:00:00.000Z',
      );
      expect(starts(week)).toEqual([
        '2027-01-17T09:00:00.000Z',
        '2027-01-18T09:00:00.000Z',
      ]);
    });

    it('does not list an occurrence in the window it was moved OUT of', async () => {
      const master = await create({
        title: 'Weekly',
        startAt: '2027-01-04T09:00:00.000Z',
        endAt: '2027-01-04T10:00:00.000Z',
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      });
      await request(app.getHttpServer())
        .patch(
          `/v1/events/${encodeURIComponent(`${master.id}@2027-01-11T09:00:00.000Z`)}?scope=this`,
        )
        .set('Cookie', cookie)
        .send({
          startAt: '2027-01-17T09:00:00.000Z',
          endAt: '2027-01-17T10:00:00.000Z',
        })
        .expect(200);

      const window = await list(
        '2027-01-10T00:00:00.000Z',
        '2027-01-14T00:00:00.000Z',
      );
      expect(window).toEqual([]);
    });

    it('does not resurrect a moved-in occurrence after the series was truncated', async () => {
      const master = await create({
        title: 'Weekly',
        startAt: '2027-01-04T09:00:00.000Z',
        endAt: '2027-01-04T10:00:00.000Z',
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      });
      const moved = `${master.id}@2027-01-25T09:00:00.000Z`;
      await request(app.getHttpServer())
        .patch(`/v1/events/${encodeURIComponent(moved)}?scope=this`)
        .set('Cookie', cookie)
        .send({
          startAt: '2027-01-26T09:00:00.000Z',
          endAt: '2027-01-26T10:00:00.000Z',
        })
        .expect(200);
      // Delete this and following from Jan 18: the moved Jan 25 one must go too.
      await request(app.getHttpServer())
        .delete(
          `/v1/events/${encodeURIComponent(`${master.id}@2027-01-18T09:00:00.000Z`)}?scope=following`,
        )
        .set('Cookie', cookie)
        .expect(200);

      const rows = await list(
        '2027-01-18T00:00:00.000Z',
        '2027-02-08T00:00:00.000Z',
      );
      expect(rows).toEqual([]);
    });
  });

  describe('occurrences that start before the window but overlap into it', () => {
    it('lists the tail of an overnight series in a window that starts after midnight', async () => {
      await create({
        title: 'Night shift',
        startAt: '2027-01-03T22:00:00.000Z', // Sunday 22:00 to Monday 02:00
        endAt: '2027-01-04T02:00:00.000Z',
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=SU',
      });
      const monday = await list(
        '2027-01-04T00:00:00.000Z',
        '2027-01-05T00:00:00.000Z',
      );
      expect(starts(monday)).toEqual(['2027-01-03T22:00:00.000Z']);
    });

    it('lists a multi-day all-day series in a window that starts on its second day', async () => {
      await create({
        title: 'Conference',
        allDay: true,
        startAt: '2027-01-04T00:00:00.000Z',
        endAt: '2027-01-07T00:00:00.000Z',
        startDate: '2027-01-04',
        endDate: '2027-01-07', // three days: Mon, Tue, Wed
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      });
      const fromTuesday = await list(
        '2027-01-05T00:00:00.000Z',
        '2027-01-06T00:00:00.000Z',
      );
      expect(fromTuesday.map((r) => r.title)).toEqual(['Conference']);
    });
  });

  describe('"this and following" keeps the total number of occurrences', () => {
    it('splits a COUNT=10 series into 3 + 7, not 3 + 10', async () => {
      const master = await create({
        title: 'Count10',
        startAt: '2027-02-01T09:00:00.000Z',
        endAt: '2027-02-01T10:00:00.000Z',
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=DAILY;COUNT=10',
      });
      await request(app.getHttpServer())
        .patch(
          `/v1/events/${encodeURIComponent(`${master.id}@2027-02-04T09:00:00.000Z`)}?scope=following`,
        )
        .set('Cookie', cookie)
        .send({ title: 'Count10 renamed' })
        .expect(200);

      const rows = await list(
        '2027-01-01T00:00:00.000Z',
        '2027-03-01T00:00:00.000Z',
      );
      expect(rows.filter((r) => r.title === 'Count10')).toHaveLength(3);
      expect(rows.filter((r) => r.title === 'Count10 renamed')).toHaveLength(7);
    });
  });

  describe('editing all events from one occurrence', () => {
    it('keeps the wall-clock time of every occurrence across DST', async () => {
      const master = await create({
        title: 'NY 9am',
        startAt: '2027-01-05T14:00:00.000Z', // 09:00 EST
        endAt: '2027-01-05T15:00:00.000Z',
        timeZone: 'America/New_York',
        recurrenceTimeZone: 'America/New_York',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=TU',
      });
      // The summer occurrence is 09:00 EDT = 13:00Z. The form re-sends its times.
      await request(app.getHttpServer())
        .patch(
          `/v1/events/${encodeURIComponent(`${master.id}@2027-06-01T13:00:00.000Z`)}?scope=all`,
        )
        .set('Cookie', cookie)
        .send({
          title: 'NY 9am v2',
          startAt: '2027-06-01T13:00:00.000Z',
          endAt: '2027-06-01T14:00:00.000Z',
        })
        .expect(200);

      const winter = await list(
        '2027-01-04T00:00:00.000Z',
        '2027-01-12T00:00:00.000Z',
      );
      const summer = await list(
        '2027-06-01T00:00:00.000Z',
        '2027-06-02T00:00:00.000Z',
      );
      expect(winter.map((r) => r.title)).toEqual(['NY 9am v2']);
      expect(starts(winter)).toEqual(['2027-01-05T14:00:00.000Z']);
      expect(starts(summer)).toEqual(['2027-06-01T13:00:00.000Z']);
    });
  });

  describe('editing all events from a later occurrence (what the web app sends)', () => {
    const weekly = () =>
      create({
        title: 'Weekly sync',
        startAt: '2027-03-01T09:00:00.000Z',
        endAt: '2027-03-01T10:00:00.000Z',
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      });
    const editAll = (
      id: string,
      occurrence: string,
      body: Record<string, unknown>,
    ) =>
      request(app.getHttpServer())
        .patch(
          `/v1/events/${encodeURIComponent(`${id}@${occurrence}`)}?scope=all`,
        )
        .set('Cookie', cookie)
        .send(body)
        .expect(200);

    it('keeps the earlier occurrences and the first date of the series', async () => {
      const master = await weekly();
      await editAll(master.id, '2027-03-22T09:00:00.000Z', {
        title: 'Weekly sync v2',
        startAt: '2027-03-22T09:00:00.000Z',
        endAt: '2027-03-22T10:00:00.000Z',
      });
      const rows = await list(
        '2027-03-01T00:00:00.000Z',
        '2027-04-06T00:00:00.000Z',
      );
      expect(rows.map((r) => r.title)).toEqual(Array(6).fill('Weekly sync v2'));
      expect(starts(rows)[0]).toBe('2027-03-01T09:00:00.000Z');
    });

    it('applies a new time of day and length to every occurrence', async () => {
      const master = await weekly();
      await editAll(master.id, '2027-03-22T09:00:00.000Z', {
        startAt: '2027-03-22T11:30:00.000Z',
        endAt: '2027-03-22T13:00:00.000Z',
      });
      const rows = await list(
        '2027-03-01T00:00:00.000Z',
        '2027-03-07T00:00:00.000Z',
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].startAt).toBe('2027-03-01T11:30:00.000Z');
      expect(rows[0].endAt).toBe('2027-03-01T13:00:00.000Z');
    });

    it('applies a longer all-day length to the whole series', async () => {
      const master = await create({
        title: 'Retreat',
        allDay: true,
        startAt: '2027-03-01T00:00:00.000Z',
        endAt: '2027-03-02T00:00:00.000Z',
        startDate: '2027-03-01',
        endDate: '2027-03-02',
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      });
      await editAll(master.id, '2027-03-15T00:00:00.000Z', {
        allDay: true,
        startAt: '2027-03-15T00:00:00.000Z',
        endAt: '2027-03-18T00:00:00.000Z',
        startDate: '2027-03-15',
        endDate: '2027-03-18', // three days
      });
      const rows = await list(
        '2027-03-01T00:00:00.000Z',
        '2027-03-03T00:00:00.000Z',
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].startDate?.slice(0, 10)).toBe('2027-03-01');
      expect(rows[0].endDate?.slice(0, 10)).toBe('2027-03-04');
    });

    it('rejects an end that is not after the start', async () => {
      const master = await weekly();
      await request(app.getHttpServer())
        .patch(
          `/v1/events/${encodeURIComponent(`${master.id}@2027-03-22T09:00:00.000Z`)}?scope=all`,
        )
        .set('Cookie', cookie)
        .send({
          startAt: '2027-03-22T09:00:00.000Z',
          endAt: '2027-03-22T08:00:00.000Z',
        })
        .expect(400);
    });
  });

  describe('deleting this and following from the first occurrence', () => {
    it('removes the whole series, leaving nothing behind to search for', async () => {
      const master = await create({
        title: 'GhostSeries',
        startAt: '2027-04-01T09:00:00.000Z',
        endAt: '2027-04-01T10:00:00.000Z',
        timeZone: 'UTC',
        recurrenceRule: 'FREQ=DAILY',
      });
      await request(app.getHttpServer())
        .delete(
          `/v1/events/${encodeURIComponent(`${master.id}@2027-04-01T09:00:00.000Z`)}?scope=following`,
        )
        .set('Cookie', cookie)
        .expect(200);

      const found = await request(app.getHttpServer())
        .get('/v1/events/search')
        .query({ q: 'GhostSeries' })
        .set('Cookie', cookie)
        .expect(200);
      expect(found.body).toEqual([]);
      // In the trash as a whole, not cut short.
      const row = await prisma.event.findUnique({ where: { id: master.id } });
      expect(row?.deletedAt).not.toBeNull();
      expect(row?.recurrenceRule).toBe('FREQ=DAILY');
    });
  });
});
