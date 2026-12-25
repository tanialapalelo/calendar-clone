import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { RemindersService } from './reminders.service';
import { GlobalLimiter } from '../common/rate-limit/global-limiter.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailerService } from '../mailer/mailer.service';
import { SchedulerLockService } from '../scheduler/scheduler-lock.service';

function uniqueConstraintError() {
  return new Prisma.PrismaClientKnownRequestError('duplicate', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

describe('RemindersService', () => {
  const now = new Date('2026-07-19T12:00:00.000Z');
  const dueEvent = {
    id: 'evt_1',
    title: 'Team sync',
    location: null,
    startAt: new Date('2026-07-19T12:30:00.000Z'),
    endAt: new Date('2026-07-19T13:00:00.000Z'),
    notifications: [{ id: 'n1', method: 'email', amount: 30, unit: 'minutes' }],
    calendar: { owner: { email: 'owner@example.com', isDemo: false } },
  };

  let service: RemindersService;
  let prisma: {
    event: { findMany: jest.Mock };
    eventReminderDelivery: { create: jest.Mock; deleteMany: jest.Mock };
  };
  let mailer: { sendReminder: jest.Mock; hasCapacity: jest.Mock };

  beforeEach(async () => {
    prisma = {
      event: { findMany: jest.fn().mockResolvedValue([dueEvent]) },
      eventReminderDelivery: {
        create: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({}),
      },
    };
    mailer = {
      sendReminder: jest.fn().mockResolvedValue(true),
      hasCapacity: jest.fn().mockReturnValue(true),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        RemindersService,
        { provide: GlobalLimiter, useValue: new GlobalLimiter() },
        { provide: PrismaService, useValue: prisma },
        { provide: MailerService, useValue: mailer },
        {
          provide: SchedulerLockService,
          useValue: {
            runExclusive: jest.fn(
              async (
                _name: string,
                _lease: number,
                fn: () => Promise<unknown>,
              ) => ({
                ran: true,
                value: await fn(),
              }),
            ),
          },
        },
      ],
    }).compile();

    service = moduleRef.get(RemindersService);
  });

  describe('tick summary log', () => {
    it('reports how many reminders were sent, without any address', async () => {
      const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      await service.tick(now);
      expect(log).toHaveBeenCalledWith('reminders: sent=1 failed=0');
      const logged = JSON.stringify(log.mock.calls);
      expect(logged).not.toContain('owner@example.com');
      log.mockRestore();
    });

    it('counts a failed send, so an outage is visible in the logs', async () => {
      mailer.sendReminder.mockResolvedValue(false);
      const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      await service.tick(now);
      expect(log).toHaveBeenCalledWith('reminders: sent=0 failed=1');
      log.mockRestore();
    });

    it('stays quiet when nothing was due', async () => {
      prisma.event.findMany.mockResolvedValue([]);
      const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      await service.tick(now);
      // Nest also flushes its own start-up lines through Logger.log; only ours count.
      const ours = log.mock.calls.filter(([m]) =>
        String(m).startsWith('reminders:'),
      );
      expect(ours).toEqual([]);
      log.mockRestore();
    });
  });

  it('sends the due reminder and records delivery', async () => {
    await service.tick(now);
    expect(mailer.sendReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'evt_1' }),
      'owner@example.com',
      dueEvent.notifications[0],
    );
    expect(prisma.eventReminderDelivery.create).toHaveBeenCalledWith({
      data: { eventId: 'evt_1', notificationId: 'n1' },
    });
  });

  it('skips sending when the delivery is already claimed (duplicate tick)', async () => {
    prisma.eventReminderDelivery.create.mockRejectedValueOnce(
      uniqueConstraintError(),
    );
    await service.tick(now);
    expect(mailer.sendReminder).not.toHaveBeenCalled();
  });

  it('releases the claim when sending fails, so it can retry later', async () => {
    mailer.sendReminder.mockResolvedValueOnce(false);
    await service.tick(now);
    expect(prisma.eventReminderDelivery.deleteMany).toHaveBeenCalledWith({
      where: { eventId: 'evt_1', notificationId: 'n1' },
    });
  });

  it('does not email demo accounts or placeholder addresses', async () => {
    prisma.event.findMany.mockResolvedValueOnce([
      {
        ...dueEvent,
        calendar: { owner: { email: 'x@demo.invalid', isDemo: true } },
      },
      {
        ...dueEvent,
        id: 'evt_2',
        calendar: { owner: { email: 'g@no-email.local', isDemo: false } },
      },
    ]);
    await service.tick(now);
    expect(mailer.sendReminder).not.toHaveBeenCalled();
    expect(prisma.eventReminderDelivery.create).not.toHaveBeenCalled();
  });

  it('only asks the database for demo-free, bounded, non-empty candidates', async () => {
    await service.tick(now);
    const where = prisma.event.findMany.mock.calls[0][0].where;
    expect(where.calendar).toEqual({ owner: { isDemo: false } });
    // Not over yet (an end-anchored reminder fires while the event runs) ...
    expect(where.OR[0]).toEqual({ recurrenceRule: null, endAt: { gte: now } });
    // Nothing from the trash, and no finished task.
    expect(where).toMatchObject({ deletedAt: null, completedAt: null });
    // ... and not further off than the look-ahead.
    expect(where.startAt.lte.getTime()).toBeGreaterThan(now.getTime());
  });

  it('pauses without claiming anything when the daily email limit is reached', async () => {
    mailer.hasCapacity.mockReturnValue(false);
    await service.tick(now);
    expect(prisma.event.findMany).not.toHaveBeenCalled();
    expect(mailer.sendReminder).not.toHaveBeenCalled();
  });

  it('reads the next page when a page comes back full', async () => {
    const full = Array.from({ length: 200 }, (_, i) => ({
      ...dueEvent,
      id: `evt_${i}`,
      notifications: [],
    }));
    prisma.event.findMany.mockResolvedValueOnce(full).mockResolvedValueOnce([]);
    await service.tick(now);
    expect(prisma.event.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.event.findMany.mock.calls[1][0]).toMatchObject({
      skip: 1,
      cursor: { id: 'evt_199' },
    });
  });
});
