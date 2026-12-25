import { BeforeApplicationShutdown, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailerService } from '../mailer/mailer.service';
import { isSuppressedRecipient } from '../mailer/recipient';
import { SchedulerLockService } from '../scheduler/scheduler-lock.service';
import { schedulerEnabled } from '../scheduler/scheduler-config';
import { computeDueReminders, NotificationItem } from './due-reminders';
import {
  REMINDER_CANDIDATE_SELECT,
  ReminderCandidateEvent,
} from './reminder-select';

const LOCK_NAME = 'reminders';
/** Longer than any realistic tick; a crashed run frees the lock by itself after this. */
const LOCK_LEASE_MS = 10 * 60_000;
/** Reminders further ahead than this are not looked at yet. */
const LOOKAHEAD_MS = 90 * 24 * 60 * 60_000;
const PAGE_SIZE = 200;
const SHUTDOWN_WAIT_MS = 20_000;

@Injectable()
export class RemindersService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(RemindersService.name);
  private inFlight: Promise<unknown> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
    private readonly locks: SchedulerLockService,
  ) {}

  /** The in-process scheduler: once a minute. */
  @Cron(CronExpression.EVERY_MINUTE, {
    name: 'reminders',
    waitForCompletion: true,
  })
  async scheduledTick(): Promise<void> {
    await this.runScheduledTick();
  }

  /**
   * One scheduled run. The lease lock makes it single-run: if a previous tick
   * is still going, or another API process is running one, this does nothing.
   * Duplicate sends are prevented a second time by the unique delivery row.
   */
  async runScheduledTick(now: Date = new Date()): Promise<void> {
    if (!schedulerEnabled()) return;
    const run = this.locks
      .runExclusive(LOCK_NAME, LOCK_LEASE_MS, () => this.tick(now))
      .then(() => undefined)
      .catch((err: unknown) => {
        this.logger.error(
          `reminder tick failed: ${err instanceof Error ? err.name : 'unknown'}`,
        );
      });
    this.inFlight = run;
    await run;
    if (this.inFlight === run) this.inFlight = null;
  }

  /** On SIGTERM, let a tick that is mid-send finish so a reminder is not cut off. */
  async beforeApplicationShutdown(): Promise<void> {
    if (!this.inFlight) return;
    await Promise.race([
      this.inFlight,
      new Promise((resolve) => setTimeout(resolve, SHUTDOWN_WAIT_MS)),
    ]);
  }

  /** Sends every due reminder. Callers that need single-run use runScheduledTick. */
  async tick(now: Date = new Date()): Promise<void> {
    if (!this.mailer.hasCapacity()) {
      this.logger.warn('reminders paused: daily email limit reached');
      return;
    }

    const tally = { sent: 0, failed: 0 };
    try {
      await this.sendDue(now, tally);
    } finally {
      // Counts only: never an address, a title or an event id.
      if (tally.sent + tally.failed > 0) {
        this.logger.log(`reminders: sent=${tally.sent} failed=${tally.failed}`);
      }
    }
  }

  private async sendDue(
    now: Date,
    tally: { sent: number; failed: number },
  ): Promise<void> {
    const where: Prisma.EventWhereInput = {
      recurrenceRule: null,
      // Not over yet (a reminder can be anchored to the end) and not too far off.
      endAt: { gte: now },
      startAt: { lte: new Date(now.getTime() + LOOKAHEAD_MS) },
      notifications: { not: Prisma.DbNull },
      calendar: { owner: { isDemo: false } },
    };

    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.event.findMany({
        where,
        select: REMINDER_CANDIDATE_SELECT,
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
        take: PAGE_SIZE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });

      for (const event of page) {
        if (
          event.calendar.owner.isDemo ||
          isSuppressedRecipient(event.calendar.owner.email)
        ) {
          continue;
        }
        for (const item of computeDueReminders(event, now)) {
          if (!this.mailer.hasCapacity()) return;
          const outcome = await this.sendOne(event, item);
          if (outcome === 'sent') tally.sent += 1;
          if (outcome === 'failed') tally.failed += 1;
        }
      }

      if (page.length < PAGE_SIZE) return;
      cursor = page[page.length - 1].id;
    }
  }

  private async sendOne(
    event: ReminderCandidateEvent,
    item: NotificationItem,
  ): Promise<'sent' | 'failed' | 'skipped'> {
    // Claim the delivery slot first: the unique constraint on
    // (eventId, notificationId) makes this safe if a tick somehow overlaps
    // with another, and it lets us tell "already sent" apart from "new".
    try {
      await this.prisma.eventReminderDelivery.create({
        data: { eventId: event.id, notificationId: item.id },
      });
    } catch (err: unknown) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return 'skipped'; // already sent (or claimed by a concurrent tick)
      }
      this.logger.error(
        `Failed to claim a reminder delivery: ${err instanceof Error ? err.name : 'unknown'}`,
      );
      return 'failed';
    }

    let sent = false;
    try {
      sent = await this.mailer.sendReminder(
        event,
        event.calendar.owner.email,
        item,
      );
    } catch (err: unknown) {
      this.logger.error(
        `Reminder send threw: ${err instanceof Error ? err.name : 'unknown'}`,
      );
    }

    if (!sent) {
      // Release the claim so the next tick retries this reminder.
      await this.prisma.eventReminderDelivery.deleteMany({
        where: { eventId: event.id, notificationId: item.id },
      });
      return 'failed';
    }
    return 'sent';
  }
}
