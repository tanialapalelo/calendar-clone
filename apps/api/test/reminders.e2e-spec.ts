// apps/api/test/reminders.e2e-spec.ts
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createE2eApp } from './utils/e2e-app';
import { makeAuthCookie } from './utils/auth-cookie';
import { RemindersService } from '../src/reminders/reminders.service';

describe('Reminders (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let reminders: RemindersService;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret';
    process.env.COOKIE_NAME = process.env.COOKIE_NAME ?? 'access_token';

    app = await createE2eApp();
    prisma = new PrismaClient();
    reminders = app.get(RemindersService);
  });

  beforeEach(async () => {
    await prisma.eventReminderDelivery.deleteMany();
    await prisma.event.deleteMany();
    await prisma.calendar.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  it('sends a due reminder once, and does not resend it on the next tick', async () => {
    const user = await prisma.user.create({
      data: { email: 'owner@example.com', name: 'Owner' },
    });
    const calendar = await prisma.calendar.create({
      data: { ownerId: user.id, name: 'Default' },
    });

    const now = new Date('2026-07-19T12:00:00.000Z');
    const startAt = new Date('2026-07-19T12:30:00.000Z');
    await prisma.event.create({
      data: {
        calendarId: calendar.id,
        title: 'Due reminder test',
        startAt,
        endAt: new Date('2026-07-19T13:00:00.000Z'),
        allDay: false,
        notifications: [
          { id: 'n1', method: 'email', amount: 30, unit: 'minutes' },
        ],
      },
    });

    await reminders.tick(now);
    const afterFirstTick = await prisma.eventReminderDelivery.findMany();
    expect(afterFirstTick).toHaveLength(1);
    expect(afterFirstTick[0]).toMatchObject({ notificationId: 'n1' });

    await reminders.tick(now);
    const afterSecondTick = await prisma.eventReminderDelivery.findMany();
    expect(afterSecondTick).toHaveLength(1); // no duplicate row/send
  });

  it('does not send a reminder that is not due yet', async () => {
    const user = await prisma.user.create({
      data: { email: 'owner2@example.com', name: 'Owner 2' },
    });
    const calendar = await prisma.calendar.create({
      data: { ownerId: user.id, name: 'Default' },
    });

    const now = new Date('2026-07-19T12:00:00.000Z');
    await prisma.event.create({
      data: {
        calendarId: calendar.id,
        title: 'Not due yet',
        startAt: new Date('2026-07-19T12:30:00.000Z'),
        endAt: new Date('2026-07-19T13:00:00.000Z'),
        allDay: false,
        notifications: [
          { id: 'n2', method: 'email', amount: 5, unit: 'minutes' },
        ],
      },
    });

    await reminders.tick(now);
    expect(await prisma.eventReminderDelivery.findMany()).toHaveLength(0);
  });

  describe('timing', () => {
    const setup = async (
      notifications: unknown[],
      start: string,
      end: string,
    ) => {
      const user = await prisma.user.create({
        data: { email: 'timing@example.com', name: 'Timing' },
      });
      const calendar = await prisma.calendar.create({
        data: { ownerId: user.id, name: 'Default' },
      });
      const event = await prisma.event.create({
        data: {
          calendarId: calendar.id,
          title: 'Timing test',
          startAt: new Date(start),
          endAt: new Date(end),
          allDay: false,
          notifications: notifications as never,
        },
      });
      return { user, event };
    };

    it('sends a reminder anchored to the end while the event is running', async () => {
      await setup(
        [
          {
            id: 'e1',
            method: 'email',
            amount: 10,
            unit: 'minutes',
            anchor: 'end',
          },
        ],
        '2026-07-19T12:00:00.000Z',
        '2026-07-19T13:00:00.000Z',
      );
      // 12:52 is inside the event and after the due time (12:50).
      await reminders.tick(new Date('2026-07-19T12:52:00.000Z'));
      expect(await prisma.eventReminderDelivery.count()).toBe(1);
    });

    it('does not send a "before start" reminder once the event has started', async () => {
      await setup(
        [
          {
            id: 's1',
            method: 'email',
            amount: 30,
            unit: 'minutes',
            anchor: 'start',
          },
        ],
        '2026-07-19T12:00:00.000Z',
        '2026-07-19T13:00:00.000Z',
      );
      await reminders.tick(new Date('2026-07-19T12:20:00.000Z'));
      expect(await prisma.eventReminderDelivery.count()).toBe(0);
    });

    it('does not send an end reminder once the event is over', async () => {
      await setup(
        [
          {
            id: 'e2',
            method: 'email',
            amount: 10,
            unit: 'minutes',
            anchor: 'end',
          },
        ],
        '2026-07-19T12:00:00.000Z',
        '2026-07-19T13:00:00.000Z',
      );
      await reminders.tick(new Date('2026-07-19T13:05:00.000Z'));
      expect(await prisma.eventReminderDelivery.count()).toBe(0);
    });
  });

  describe('editing an event after its reminder was sent', () => {
    const notifications = [
      {
        id: 'n1',
        method: 'email',
        amount: 30,
        unit: 'minutes',
        anchor: 'start',
      },
    ];

    const sendFirstReminder = async () => {
      const user = await prisma.user.create({
        data: { email: 'resched@example.com', name: 'Resched' },
      });
      const calendar = await prisma.calendar.create({
        data: { ownerId: user.id, name: 'Default' },
      });
      const event = await prisma.event.create({
        data: {
          calendarId: calendar.id,
          title: 'Reschedule me',
          startAt: new Date('2026-07-19T12:30:00.000Z'),
          endAt: new Date('2026-07-19T13:00:00.000Z'),
          allDay: false,
          notifications,
        },
      });
      await reminders.tick(new Date('2026-07-19T12:00:00.000Z'));
      expect(await prisma.eventReminderDelivery.count()).toBe(1);
      return {
        event,
        cookie: makeAuthCookie({ userId: user.id, email: user.email }),
      };
    };

    it('reminds again when the event moves to a later time', async () => {
      const { event, cookie } = await sendFirstReminder();
      await request(app.getHttpServer())
        .patch(`/v1/events/${event.id}`)
        .set('Cookie', cookie)
        .send({
          startAt: '2026-07-19T15:00:00.000Z',
          endAt: '2026-07-19T15:30:00.000Z',
        })
        .expect(200);
      expect(await prisma.eventReminderDelivery.count()).toBe(0);

      await reminders.tick(new Date('2026-07-19T14:35:00.000Z'));
      expect(await prisma.eventReminderDelivery.count()).toBe(1);
    });

    it('does not remind again for an edit that changes neither time nor reminders', async () => {
      const { event, cookie } = await sendFirstReminder();
      await request(app.getHttpServer())
        .patch(`/v1/events/${event.id}`)
        .set('Cookie', cookie)
        .send({
          title: 'Renamed',
          startAt: '2026-07-19T12:30:00.000Z',
          endAt: '2026-07-19T13:00:00.000Z',
          notifications,
        })
        .expect(200);
      expect(await prisma.eventReminderDelivery.count()).toBe(1);
    });

    it('reminds again for a reminder that was changed, but not for one left alone', async () => {
      const { event, cookie } = await sendFirstReminder();
      await request(app.getHttpServer())
        .patch(`/v1/events/${event.id}`)
        .set('Cookie', cookie)
        .send({
          notifications: [
            ...notifications,
            {
              id: 'n2',
              method: 'email',
              amount: 5,
              unit: 'minutes',
              anchor: 'start',
            },
          ],
        })
        .expect(200);
      // n1 was already sent and is unchanged: its record stays.
      expect(await prisma.eventReminderDelivery.count()).toBe(1);

      await request(app.getHttpServer())
        .patch(`/v1/events/${event.id}`)
        .set('Cookie', cookie)
        .send({
          notifications: [
            {
              id: 'n1',
              method: 'email',
              amount: 20,
              unit: 'minutes',
              anchor: 'start',
            },
            notifications[0] && {
              id: 'n2',
              method: 'email',
              amount: 5,
              unit: 'minutes',
              anchor: 'start',
            },
          ],
        })
        .expect(200);
      // n1 changed (30 -> 20 minutes): it may fire again.
      expect(await prisma.eventReminderDelivery.count()).toBe(0);
    });
  });
});
