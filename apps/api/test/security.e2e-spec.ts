import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createE2eApp } from './utils/e2e-app';
import { makeAuthCookie } from './utils/auth-cookie';

describe('Security and abuse controls (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let owner: { id: string; email: string };
  let cookie: string;
  let eventId: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = new PrismaClient();
  });

  beforeEach(async () => {
    await prisma.invitation.deleteMany();
    await prisma.eventAttendee.deleteMany();
    await prisma.event.deleteMany();
    await prisma.calendar.deleteMany();
    await prisma.user.deleteMany();
    owner = await prisma.user.create({
      data: { email: 'owner@example.com', name: 'Owner' },
    });
    cookie = makeAuthCookie({ userId: owner.id, email: owner.email });
    const cal = await prisma.calendar.create({
      data: { ownerId: owner.id, name: 'C' },
    });
    const t = new Date(Date.now() + 36e5);
    const ev = await prisma.event.create({
      data: {
        calendarId: cal.id,
        title: 'Plan',
        startAt: t,
        endAt: new Date(t.getTime() + 36e5),
      },
    });
    eventId = ev.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  describe('CSRF origin check', () => {
    it('refuses a state-changing request from another origin', async () => {
      await request(app.getHttpServer())
        .post('/v1/auth/logout')
        .set('Origin', 'https://evil.example')
        .set('Cookie', cookie)
        .expect(403);
    });

    it('accepts the configured web origin', async () => {
      await request(app.getHttpServer())
        .post('/v1/auth/logout')
        .set('Origin', process.env.WEB_ORIGIN ?? 'http://localhost:3000')
        .set('Cookie', cookie)
        .expect(200);
    });
  });

  describe('diagnostic and health routes', () => {
    it('has no debug-sentry route', async () => {
      await request(app.getHttpServer()).get('/v1/debug-sentry').expect(404);
    });

    it('has no hello-world or db-health route', async () => {
      await request(app.getHttpServer()).get('/v1').expect(404);
      await request(app.getHttpServer()).get('/v1/db-health').expect(404);
    });

    it('GET /v1/health is a cheap liveness answer', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/health')
        .expect(200);
      expect(res.body.ok).toBe(true);
    });

    it('GET /v1/health/ready checks the database', async () => {
      const res = await request(app.getHttpServer())
        .get('/v1/health/ready')
        .expect(200);
      expect(res.body).toMatchObject({ ok: true, db: true });
    });
  });

  describe('security headers on the API', () => {
    it('sends nosniff and a locked-down CSP, and no X-Powered-By', async () => {
      const res = await request(app.getHttpServer()).get('/v1/health');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toContain(
        "default-src 'none'",
      );
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('invitations', () => {
    const post = (body: unknown, c = cookie) =>
      request(app.getHttpServer())
        .post(`/v1/events/${eventId}/invitations`)
        .set('Cookie', c)
        .send(body as object);

    it('rejects an address that is not an email', async () => {
      await post({ emails: ['not-an-email'] }).expect(400);
      expect(await prisma.invitation.count()).toBe(0);
    });

    it('rejects an empty list and an oversized list', async () => {
      await post({ emails: [] }).expect(400);
      const many = Array.from({ length: 21 }, (_, i) => `g${i}@example.com`);
      await post({ emails: many }).expect(400);
    });

    it('accepts valid addresses', async () => {
      const res = await post({ emails: ['guest@example.com'] }).expect(201);
      expect(res.body[0]).toMatchObject({ email: 'guest@example.com' });
    });

    it('refuses demo accounts, so a demo can never send mail to strangers', async () => {
      const demo = await prisma.user.create({
        data: { email: 'demo-x@demo.invalid', isDemo: true },
      });
      const cal = await prisma.calendar.create({
        data: { ownerId: demo.id, name: 'D' },
      });
      const t = new Date(Date.now() + 36e5);
      const ev = await prisma.event.create({
        data: { calendarId: cal.id, title: 'demo ev', startAt: t, endAt: t },
      });
      await request(app.getHttpServer())
        .post(`/v1/events/${ev.id}/invitations`)
        .set('Cookie', makeAuthCookie({ userId: demo.id, email: demo.email }))
        .send({ emails: ['victim@example.com'] })
        .expect(403);
      expect(await prisma.invitation.count()).toBe(0);
    });

    it('does not let another user invite on my event', async () => {
      const intruder = await prisma.user.create({
        data: { email: 'intruder@example.com' },
      });
      await post(
        { emails: ['guest@example.com'] },
        makeAuthCookie({ userId: intruder.id, email: intruder.email }),
      ).expect(403);
    });

    it('applies a per-user hourly cap on invitations', async () => {
      process.env.INVITES_PER_USER_PER_HOUR = '2';
      try {
        await post({ emails: ['a@example.com', 'b@example.com'] }).expect(201);
        await post({ emails: ['c@example.com'] }).expect(429);
      } finally {
        delete process.env.INVITES_PER_USER_PER_HOUR;
      }
    });
  });

  describe('RSVP', () => {
    it('rejects a value that is not accepted, declined or tentative', async () => {
      await request(app.getHttpServer())
        .post('/v1/invitations/some-token/rsvp')
        .send({ rsvp: 'banana' })
        .expect(400);
    });

    it('answers 404 for an unknown token with a valid value', async () => {
      await request(app.getHttpServer())
        .post('/v1/invitations/some-token/rsvp')
        .send({ rsvp: 'accepted' })
        .expect(404);
    });
  });

  describe('input limits', () => {
    it('rejects an absurdly long event title', async () => {
      await request(app.getHttpServer())
        .post('/v1/events')
        .set('Cookie', cookie)
        .send({
          title: 'x'.repeat(5000),
          startAt: new Date(Date.now() + 36e5).toISOString(),
          endAt: new Date(Date.now() + 72e5).toISOString(),
        })
        .expect(400);
    });
  });
});

describe('Per-IP throttling (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createE2eApp({ throttle: true });
  });
  afterAll(async () => {
    await app.close();
  });

  it('limits demo creation per IP', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await request(app.getHttpServer()).post('/v1/auth/demo');
      codes.push(res.status);
    }
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes.slice(5)).toEqual([429, 429]);
  });

  it('limits sign-in starts per IP', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await request(app.getHttpServer()).get(
        '/v1/auth/google/start',
      );
      codes.push(res.status);
    }
    expect(codes.filter((c) => c === 429).length).toBeGreaterThan(0);
  });
});
