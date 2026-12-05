import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createE2eApp } from './utils/e2e-app';
import { RemindersService } from '../src/reminders/reminders.service';
import { DemoCleanupService } from '../src/demo/demo-cleanup.service';
import { SchedulerLockService } from '../src/scheduler/scheduler-lock.service';
import { MailerService } from '../src/mailer/mailer.service';

describe('Scheduler (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let reminders: RemindersService;
  let cleanup: DemoCleanupService;
  let locks: SchedulerLockService;
  let mailer: MailerService;

  const now = new Date('2026-07-19T12:00:00.000Z');

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = new PrismaClient();
    reminders = app.get(RemindersService);
    cleanup = app.get(DemoCleanupService);
    locks = app.get(SchedulerLockService);
    mailer = app.get(MailerService);
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    await prisma.schedulerLock.deleteMany();
    await prisma.eventReminderDelivery.deleteMany();
    await prisma.event.deleteMany();
    await prisma.calendar.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  async function dueEventFor(email: string, isDemo = false) {
    const user = await prisma.user.create({ data: { email, isDemo } });
    const cal = await prisma.calendar.create({
      data: { ownerId: user.id, name: 'C' },
    });
    return prisma.event.create({
      data: {
        calendarId: cal.id,
        title: 'Due',
        startAt: new Date('2026-07-19T12:30:00.000Z'),
        endAt: new Date('2026-07-19T13:00:00.000Z'),
        notifications: [
          { id: 'n1', method: 'email', amount: 30, unit: 'minutes' },
        ],
      },
    });
  }

  describe('lease lock', () => {
    it('grants the lock to one caller at a time', async () => {
      expect(await locks.tryAcquire('job', 60_000)).toBe(true);
      expect(await locks.tryAcquire('job', 60_000)).toBe(false);
    });

    it('releases, so the next run can start', async () => {
      await locks.tryAcquire('job', 60_000);
      await locks.release('job');
      expect(await locks.tryAcquire('job', 60_000)).toBe(true);
    });

    it("lets a new run take over once a crashed run's lease has expired", async () => {
      await prisma.schedulerLock.create({
        data: {
          name: 'job',
          owner: 'dead-process',
          lockedUntil: new Date(Date.now() - 1000),
        },
      });
      expect(await locks.tryAcquire('job', 60_000)).toBe(true);
    });

    it('never lets a stale owner release a lock someone else now holds', async () => {
      await prisma.schedulerLock.create({
        data: {
          name: 'job',
          owner: 'someone-else',
          lockedUntil: new Date(Date.now() + 60_000),
        },
      });
      await locks.release('job');
      expect(await prisma.schedulerLock.count({ where: { name: 'job' } })).toBe(
        1,
      );
    });
  });

  describe('reminders', () => {
    it('two overlapping scheduled ticks send the email exactly once', async () => {
      await dueEventFor('owner@example.com');
      const send = jest
        .spyOn(mailer, 'sendReminder')
        .mockImplementation(async () => {
          await new Promise((r) => setTimeout(r, 150));
          return true;
        });
      await Promise.all([
        reminders.runScheduledTick(now),
        reminders.runScheduledTick(now),
      ]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(await prisma.eventReminderDelivery.count()).toBe(1);
    });

    it('a later tick after the first finished still sends nothing new', async () => {
      await dueEventFor('owner@example.com');
      const send = jest.spyOn(mailer, 'sendReminder').mockResolvedValue(true);
      await reminders.runScheduledTick(now);
      await reminders.runScheduledTick(now);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('never emails demo accounts or placeholder addresses', async () => {
      await dueEventFor('demo-1@demo.invalid', true);
      await dueEventFor('google-123@no-email.local');
      const send = jest.spyOn(mailer, 'sendReminder').mockResolvedValue(true);
      await reminders.runScheduledTick(now);
      expect(send).not.toHaveBeenCalled();
    });

    it('does nothing when the scheduler is switched off', async () => {
      await dueEventFor('owner@example.com');
      const send = jest.spyOn(mailer, 'sendReminder').mockResolvedValue(true);
      process.env.SCHEDULER_ENABLED = 'false';
      try {
        await reminders.runScheduledTick(now);
      } finally {
        delete process.env.SCHEDULER_ENABLED;
      }
      expect(send).not.toHaveBeenCalled();
    });

    it('releases the lock even when a tick throws', async () => {
      jest.spyOn(prisma.event, 'findMany'); // keep the real client untouched
      await dueEventFor('owner@example.com');
      jest.spyOn(mailer, 'sendReminder').mockRejectedValue(new Error('boom'));
      await reminders.runScheduledTick(now);
      expect(await locks.tryAcquire('reminders', 60_000)).toBe(true);
    });
  });

  describe('demo wipe', () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

    it('deletes demo users older than the cutoff with all their data, and nobody else', async () => {
      const oldDemo = await prisma.user.create({
        data: {
          email: 'demo-old@demo.invalid',
          isDemo: true,
          createdAt: hoursAgo(5),
        },
      });
      const cal = await prisma.calendar.create({
        data: { ownerId: oldDemo.id, name: 'x' },
      });
      const t = new Date();
      await prisma.event.create({
        data: { calendarId: cal.id, title: 'e', startAt: t, endAt: t },
      });
      await prisma.user.create({
        data: {
          email: 'demo-new@demo.invalid',
          isDemo: true,
          createdAt: hoursAgo(0.1),
        },
      });
      await prisma.user.create({
        data: {
          email: 'real@example.com',
          isDemo: false,
          createdAt: hoursAgo(500),
        },
      });

      const removed = await cleanup.wipe(hoursAgo(1));
      expect(removed).toBe(1);
      const left = await prisma.user.findMany({ orderBy: { email: 'asc' } });
      expect(left.map((u) => u.email)).toEqual([
        'demo-new@demo.invalid',
        'real@example.com',
      ]);
      expect(await prisma.event.count()).toBe(0);
      expect(await prisma.calendar.count()).toBe(0);
    });

    it('is idempotent: a second run finds nothing to do', async () => {
      await prisma.user.create({
        data: {
          email: 'demo-old@demo.invalid',
          isDemo: true,
          createdAt: hoursAgo(5),
        },
      });
      expect(await cleanup.wipe(hoursAgo(1))).toBe(1);
      expect(await cleanup.wipe(hoursAgo(1))).toBe(0);
    });

    it('the scheduled run holds the lock, so two instances cannot both wipe', async () => {
      await prisma.user.create({
        data: {
          email: 'demo-old@demo.invalid',
          isDemo: true,
          createdAt: hoursAgo(5),
        },
      });
      await locks.tryAcquire('demo-wipe', 60_000); // another instance is mid-run
      await cleanup.runNightlyWipe();
      expect(await prisma.user.count()).toBe(1);
    });

    it('a startup catch-up removes demos past the maximum age only', async () => {
      await prisma.user.create({
        data: {
          email: 'demo-ancient@demo.invalid',
          isDemo: true,
          createdAt: hoursAgo(30),
        },
      });
      await prisma.user.create({
        data: {
          email: 'demo-recent@demo.invalid',
          isDemo: true,
          createdAt: hoursAgo(3),
        },
      });
      await cleanup.runCatchUp();
      const left = await prisma.user.findMany();
      expect(left.map((u) => u.email)).toEqual(['demo-recent@demo.invalid']);
    });
  });
});
