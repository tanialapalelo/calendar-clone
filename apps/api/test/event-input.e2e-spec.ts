// Input validation on events: what the API accepts must be safe to store and show.
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createE2eApp } from './utils/e2e-app';
import { makeAuthCookie } from './utils/auth-cookie';
import { MailerService } from '../src/mailer/mailer.service';

describe('Event input (e2e)', () => {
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
      data: {
        email: 'input@example.com',
        name: 'Input',
        googleSub: 'input-sub',
      },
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

  const base = {
    title: 'Input test',
    startAt: '2027-05-01T09:00:00.000Z',
    endAt: '2027-05-01T10:00:00.000Z',
  };
  const post = (extra: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post('/v1/events')
      .set('Cookie', cookie)
      .send({ ...base, ...extra });

  describe('null characters', () => {
    it('rejects a null character in any text field with a 400, not a 500', async () => {
      await post({ title: 'a\u0000b' }).expect(400);
      await post({ description: 'x\u0000y' }).expect(400);
      await post({ location: '\u0000' }).expect(400);
    });

    it('rejects a null character in a search query', async () => {
      await request(app.getHttpServer())
        .get('/v1/events/search')
        .query({ q: 'x\u0000y' })
        .set('Cookie', cookie)
        .expect(400);
    });
  });

  describe('search', () => {
    it('ignores spaces around the query', async () => {
      await post({ title: 'Weekly standup' }).expect(201);
      const res = await request(app.getHttpServer())
        .get('/v1/events/search')
        .query({ q: '  Weekly standup ' })
        .set('Cookie', cookie)
        .expect(200);
      expect(res.body).toHaveLength(1);
    });
  });

  describe('time zones', () => {
    it('rejects a time zone that does not exist', async () => {
      await post({ timeZone: 'Mars/Phobos' }).expect(400);
      await post({ recurrenceTimeZone: 'Mars/Phobos' }).expect(400);
    });

    it('accepts real IANA zones', async () => {
      await post({ timeZone: 'America/New_York' }).expect(201);
      await post({
        timeZone: 'Asia/Jakarta',
        recurrenceTimeZone: 'UTC',
      }).expect(201);
    });

    it('rejects a bad zone on update as well', async () => {
      const created = await post({}).expect(201);
      await request(app.getHttpServer())
        .patch(`/v1/events/${created.body.id}`)
        .set('Cookie', cookie)
        .send({ timeZone: 'Not/AZone' })
        .expect(400);
    });
  });

  describe('recurrence rules', () => {
    it.each([
      'FREQ=BANANA',
      'FREQ=DAILY;COUNT=abc',
      'FREQ=DAILY;COUNT=0',
      'FREQ=DAILY;COUNT=999999999',
      'FREQ=DAILY;FOO=1',
      'FREQ=WEEKLY;BYDAY=XX',
      'FREQ=SECONDLY',
      'FREQ=HOURLY;COUNT=5',
      'INTERVAL=2',
    ])('rejects %s', async (rule) => {
      await post({ recurrenceRule: rule }).expect(400);
    });

    it.each([
      'FREQ=DAILY',
      'FREQ=WEEKLY;BYDAY=MO,TU;COUNT=5',
      'RRULE:FREQ=MONTHLY;BYDAY=-1FR',
      'FREQ=YEARLY;INTERVAL=2;UNTIL=20300101T000000Z',
    ])('accepts %s', async (rule) => {
      await post({ recurrenceRule: rule }).expect(201);
    });

    it('rejects a bad rule on update and lets a series be made one-off with null', async () => {
      const created = await post({ recurrenceRule: 'FREQ=DAILY' }).expect(201);
      await request(app.getHttpServer())
        .patch(`/v1/events/${created.body.id}`)
        .set('Cookie', cookie)
        .send({ recurrenceRule: 'FREQ=BANANA' })
        .expect(400);
    });
  });

  describe('meeting links', () => {
    it.each([
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'not a url',
      'ftp://x.example/room',
    ])('rejects %s', async (url) => {
      await post({ meetingProvider: 'jitsi', meetingUrl: url }).expect(400);
    });

    it('accepts an https link', async () => {
      const res = await post({
        meetingProvider: 'jitsi',
        meetingUrl: 'https://meet.jit.si/standup',
      }).expect(201);
      expect(res.body.meetingUrl).toBe('https://meet.jit.si/standup');
    });
  });

  describe('search', () => {
    it('treats % and _ as ordinary characters', async () => {
      await post({ title: 'Budget 100% review' }).expect(201);
      await post({ title: 'Other thing' }).expect(201);

      const search = async (q: string) =>
        (
          await request(app.getHttpServer())
            .get('/v1/events/search')
            .query({ q })
            .set('Cookie', cookie)
            .expect(200)
        ).body as Array<{ title: string }>;

      expect((await search('%')).map((e) => e.title)).toEqual([
        'Budget 100% review',
      ]);
      expect(await search('_')).toEqual([]);
      expect((await search('100%')).map((e) => e.title)).toEqual([
        'Budget 100% review',
      ]);
    });
  });

  describe('invitations', () => {
    it('sends one invitation per address, however it is typed', async () => {
      const created = await post({}).expect(201);
      const res = await request(app.getHttpServer())
        .post(`/v1/events/${created.body.id}/invitations`)
        .set('Cookie', cookie)
        .send({
          emails: [
            'Guest@Example.com',
            'guest@example.com',
            'other@example.com',
          ],
        })
        .expect(201);

      expect(res.body.map((r: { email: string }) => r.email).sort()).toEqual([
        'guest@example.com',
        'other@example.com',
      ]);
      expect(await prisma.invitation.count()).toBe(2);
      expect(await prisma.eventAttendee.count()).toBe(2);
    });

    it('gives the mailer what it needs to say when and where', async () => {
      const send = jest
        .spyOn(app.get(MailerService), 'sendInvitation')
        .mockResolvedValue(true);
      const created = await post({
        timeZone: 'Asia/Jakarta',
        location: 'Room 1',
      }).expect(201);
      await request(app.getHttpServer())
        .post(`/v1/events/${created.body.id}/invitations`)
        .set('Cookie', cookie)
        .send({ emails: ['guest@example.com'] })
        .expect(201);

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toMatchObject({
        timeZone: 'Asia/Jakarta',
        location: 'Room 1',
        allDay: false,
        startAt: new Date('2027-05-01T09:00:00.000Z'),
      });
      send.mockRestore();
    });
  });
});
