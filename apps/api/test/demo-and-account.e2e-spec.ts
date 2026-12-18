import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { createE2eApp } from './utils/e2e-app';
import { makeAuthCookie } from './utils/auth-cookie';

const COOKIE = process.env.COOKIE_NAME ?? 'access_token';

function sessionCookieFrom(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const hit = (raw ?? []).find((c) => c.startsWith(`${COOKIE}=`));
  if (!hit) throw new Error('no session cookie was set');
  return hit.split(';')[0];
}

describe('Demo accounts and account deletion (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = new PrismaClient();
  });

  beforeEach(async () => {
    delete process.env.DEMO_MAX_PER_HOUR;
    delete process.env.DEMO_MAX_ACTIVE;
    await prisma.invitation.deleteMany();
    await prisma.eventAttendee.deleteMany();
    await prisma.event.deleteMany();
    await prisma.calendar.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  it('GET /v1/auth/demo (the old shared login) no longer exists', async () => {
    await request(app.getHttpServer()).get('/v1/auth/demo').expect(404);
  });

  it('POST /v1/auth/demo seeds sample events in the visitor time zone', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/demo')
      .send({ timeZone: 'Asia/Jakarta' })
      .expect(200);

    const events = await prisma.event.findMany();
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect(e.timeZone).toBe('Asia/Jakarta');
    const standup = events.find((e) => e.title === 'Team standup')!;
    // 09:00 in Jakarta (UTC+7) is 02:00 UTC.
    expect(standup.startAt.getUTCHours()).toBe(2);
  });

  it('POST /v1/auth/demo rejects a time zone that does not exist', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/demo')
      .send({ timeZone: 'Mars/Phobos' })
      .expect(400);
    expect(await prisma.user.count()).toBe(0);
  });

  it('POST /v1/auth/demo creates a private demo user and sets a hardened cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/demo')
      .expect(200);

    const setCookie = (res.headers['set-cookie'] as unknown as string[]).join(
      ';',
    );
    expect(setCookie).toContain(`${COOKIE}=`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Path=\//i);
    expect(setCookie).not.toMatch(/Domain=/i);
    // The token must never travel in a URL or in the body.
    expect(JSON.stringify(res.body)).not.toMatch(/eyJ/);

    const me = await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Cookie', sessionCookieFrom(res))
      .expect(200);
    expect(me.body.user.isDemo).toBe(true);
    expect(me.body.user.email).toMatch(/@demo\.invalid$/);
  });

  it('gives every visit its own account with its own sample data', async () => {
    const a = await request(app.getHttpServer())
      .post('/v1/auth/demo')
      .expect(200);
    const b = await request(app.getHttpServer())
      .post('/v1/auth/demo')
      .expect(200);

    const users = await prisma.user.findMany({ where: { isDemo: true } });
    expect(users).toHaveLength(2);

    const from = new Date(Date.now() - 7 * 864e5).toISOString();
    const to = new Date(Date.now() + 30 * 864e5).toISOString();
    const listA = await request(app.getHttpServer())
      .get(`/v1/events?from=${from}&to=${to}`)
      .set('Cookie', sessionCookieFrom(a))
      .expect(200);
    expect(listA.body.length).toBeGreaterThan(0);

    // Editing in one demo must not show in the other.
    const created = await request(app.getHttpServer())
      .post('/v1/events')
      .set('Cookie', sessionCookieFrom(a))
      .send({
        title: 'Only in A',
        startAt: new Date(Date.now() + 36e5).toISOString(),
        endAt: new Date(Date.now() + 72e5).toISOString(),
      })
      .expect(201);
    await request(app.getHttpServer())
      .get(`/v1/events/${created.body.id}`)
      .set('Cookie', sessionCookieFrom(b))
      .expect(404);
  });

  it('refuses new demo accounts once the global hourly cap is used', async () => {
    // The counter lives in the app instance, so use a fresh one for a clean count.
    const fresh = await createE2eApp();
    try {
      process.env.DEMO_MAX_PER_HOUR = '2';
      await request(fresh.getHttpServer()).post('/v1/auth/demo').expect(200);
      await request(fresh.getHttpServer()).post('/v1/auth/demo').expect(200);
      await request(fresh.getHttpServer()).post('/v1/auth/demo').expect(429);
    } finally {
      await fresh.close();
    }
  });

  it('refuses new demo accounts while too many exist', async () => {
    process.env.DEMO_MAX_ACTIVE = '1';
    await request(app.getHttpServer()).post('/v1/auth/demo').expect(200);
    await request(app.getHttpServer()).post('/v1/auth/demo').expect(429);
  });

  it('DELETE /v1/auth/account needs the confirmation word', async () => {
    const user = await prisma.user.create({
      data: { email: 'del@example.com' },
    });
    const cookie = makeAuthCookie({ userId: user.id, email: user.email });
    await request(app.getHttpServer())
      .delete('/v1/auth/account')
      .set('Cookie', cookie)
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .delete('/v1/auth/account')
      .set('Cookie', cookie)
      .send({ confirm: 'nope' })
      .expect(400);
    expect(await prisma.user.count()).toBe(1);
  });

  it('DELETE /v1/auth/account needs a session', async () => {
    await request(app.getHttpServer())
      .delete('/v1/auth/account')
      .send({ confirm: 'DELETE' })
      .expect(401);
  });

  it("deletes the user, their data, and their address on other people's events", async () => {
    const leaver = await prisma.user.create({
      data: { email: 'leaver@example.com', name: 'Leaver' },
    });
    const other = await prisma.user.create({
      data: { email: 'other@example.com' },
    });
    const myCal = await prisma.calendar.create({
      data: { ownerId: leaver.id, name: 'Mine' },
    });
    const otherCal = await prisma.calendar.create({
      data: { ownerId: other.id, name: 'Theirs' },
    });
    const t = new Date(Date.now() + 36e5);
    await prisma.event.create({
      data: { calendarId: myCal.id, title: 'mine', startAt: t, endAt: t },
    });
    const theirs = await prisma.event.create({
      data: { calendarId: otherCal.id, title: 'theirs', startAt: t, endAt: t },
    });
    await prisma.eventAttendee.create({
      data: { eventId: theirs.id, email: 'leaver@example.com' },
    });
    await prisma.invitation.create({
      data: {
        eventId: theirs.id,
        email: 'leaver@example.com',
        token: 'tok-leaver',
        expiresAt: new Date(Date.now() + 864e5),
      },
    });

    const cookie = makeAuthCookie({ userId: leaver.id, email: leaver.email });
    const res = await request(app.getHttpServer())
      .delete('/v1/auth/account')
      .set('Cookie', cookie)
      .send({ confirm: 'DELETE' })
      .expect(204);

    expect(
      await prisma.user.findUnique({ where: { id: leaver.id } }),
    ).toBeNull();
    expect(await prisma.calendar.count({ where: { ownerId: leaver.id } })).toBe(
      0,
    );
    expect(
      await prisma.eventAttendee.count({
        where: { email: 'leaver@example.com' },
      }),
    ).toBe(0);
    expect(
      await prisma.invitation.count({ where: { email: 'leaver@example.com' } }),
    ).toBe(0);
    // The other person keeps their own event and account.
    expect(await prisma.event.count({ where: { id: theirs.id } })).toBe(1);
    expect(
      await prisma.user.findUnique({ where: { id: other.id } }),
    ).not.toBeNull();
    // The cookie is cleared.
    expect(
      (res.headers['set-cookie'] as unknown as string[]).join(';'),
    ).toMatch(/max-age=0|expires=/i);
  });

  it('a session for a deleted user stops working at once', async () => {
    const user = await prisma.user.create({
      data: { email: 'gone@example.com' },
    });
    const cookie = makeAuthCookie({ userId: user.id, email: user.email });
    await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    await prisma.user.delete({ where: { id: user.id } });
    await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Cookie', cookie)
      .expect(401);
  });

  it('rejects a token that is not signed with HS256 and the real secret', async () => {
    const user = await prisma.user.create({
      data: { email: 'forge@example.com' },
    });
    const none = jwt.sign({ sub: user.id, email: user.email }, '', {
      algorithm: 'none',
    });
    await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Cookie', `${COOKIE}=${none}`)
      .expect(401);
    const wrong = jwt.sign(
      { sub: user.id, email: user.email },
      'another-secret',
    );
    await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Cookie', `${COOKIE}=${wrong}`)
      .expect(401);
  });
});
