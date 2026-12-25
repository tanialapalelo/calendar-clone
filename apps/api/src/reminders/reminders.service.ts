import { BeforeApplicationShutdown, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { GlobalLimiter } from '../common/rate-limit/global-limiter.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailerService } from '../mailer/mailer.service';
import { isSuppressedRecipient } from '../mailer/recipient';
import { SchedulerLockService } from '../scheduler/scheduler-lock.service';
import { schedulerEnabled } from '../scheduler/scheduler-config';
import {
  computeDueReminders,
  longestLeadMs,
  NotificationItem,
} from './due-reminders';
import { EVENT_SELECT, EXCEPTION_SELECT } from '../events/event-select';
import type { EventRow } from '../events/event-select';
import { expandRecurringMaster } from '../events/recurrence/expand';
import { exceptionKey } from '../events/recurrence/instance-id';

const LOCK_NAME = 'reminders';
/** Longer than any realistic tick; a crashed run frees the lock by itself after this. */
const LOCK_LEASE_MS = 10 * 60_000;
/** Reminders further ahead than this are not looked at yet. */
const DAY_MS = 24 * 60 * 60_000;
const LOOKAHEAD_MS = 90 * DAY_MS;
const PAGE_SIZE = 200;
/** Reminder emails one account gets in a day. */
const MAX_PER_OWNER_PER_DAY = 50;

/** What a reminder needs to know about an event, or one occurrence of a series. */
type Upcoming = Pick<
  EventRow,
  | 'id'
  | 'title'
  | 'location'
  | 'startAt'
  | 'endAt'
  | 'allDay'
  | 'startDate'
  | 'endDate'
  | 'timeZone'
  | 'notifications'
> & { recurringEventId?: string | null; completedAt?: Date | null };
const SHUTDOWN_WAIT_MS = 20_000;

@Injectable()
export class RemindersService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(RemindersService.name);
  private inFlight: Promise<unknown> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
    private readonly locks: SchedulerLockService,
    private readonly limiter: GlobalLimiter,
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
      deletedAt: null,
      completedAt: null,
      // Not over yet (a reminder can be anchored to the end) and not too far
      // off. A series has to be expanded to know, so every started one counts.
      OR: [
        { recurrenceRule: null, endAt: { gte: now } },
        { recurrenceRule: { not: null } },
      ],
      startAt: { lte: new Date(now.getTime() + LOOKAHEAD_MS) },
      notifications: { not: Prisma.DbNull },
      calendar: { owner: { isDemo: false } },
    };

    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.event.findMany({
        where,
        select: EVENT_SELECT,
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
        // The app's daily email is shared by everybody: one account gets a part.
        const mine = `reminders:${event.calendar.ownerId}`;
        for (const upcoming of await this.upcoming(event, now)) {
          for (const item of computeDueReminders(upcoming, now)) {
            if (!this.mailer.hasCapacity()) return;
            if (!this.limiter.hasCapacity(mine, MAX_PER_OWNER_PER_DAY, DAY_MS))
              continue;
            const outcome = await this.sendOne(
              upcoming,
              event.calendar.owner.email,
              item,
            );
            if (outcome === 'sent') {
              tally.sent += 1;
              this.limiter.take(mine, MAX_PER_OWNER_PER_DAY, DAY_MS);
            }
            if (outcome === 'failed') tally.failed += 1;
          }
        }
      }

      if (page.length < PAGE_SIZE) return;
      cursor = page[page.length - 1].id;
    }
  }

  /** The event itself, or the occurrences of a series a reminder may be due for. */
  private async upcoming(event: EventRow, now: Date): Promise<Upcoming[]> {
    if (!event.recurrenceRule) return [event];
    // One occurrence can have reminders of its own, so its changes are read
    // before deciding how far to look ahead.
    const exceptions = await this.prisma.eventRecurrenceException.findMany({
      where: {
        eventId: event.id,
        OR: [
          {
            originalStartAt: {
              gte: new Date(
                now.getTime() -
                  (event.endAt.getTime() - event.startAt.getTime()) -
                  DAY_MS,
              ),
              lte: new Date(now.getTime() + LOOKAHEAD_MS),
            },
          },
          { endAt: { gte: now } },
        ],
      },
      select: EXCEPTION_SELECT,
    });
    const lead = Math.min(
      LOOKAHEAD_MS,
      Math.max(
        longestLeadMs(event.notifications),
        ...exceptions.map((x) => longestLeadMs(x.notifications)),
      ),
    );
    const byKey = new Map(
      exceptions.map((x) => [exceptionKey(x.eventId, x.originalStartAt), x]),
    );
    return expandRecurringMaster(
      event,
      new Date(now.getTime() - 1),
      new Date(now.getTime() + lead + 60_000),
      byKey,
    ).filter((o) => !o.completedAt);
  }

  private async sendOne(
    event: Upcoming,
    toEmail: string,
    item: NotificationItem,
  ): Promise<'sent' | 'failed' | 'skipped'> {
    // A series sends each reminder once per occurrence. An occurrence that is
    // moved starts at another time, so its reminders are due again.
    const claim = {
      eventId: event.recurringEventId ?? event.id,
      notificationId: item.id,
      ...(event.recurringEventId ? { occurrenceAt: event.startAt } : {}),
    };
    // Claim the delivery slot first: the unique constraint on
    // (eventId, notificationId, occurrenceAt) makes this safe if a tick somehow overlaps
    // with another, and it lets us tell "already sent" apart from "new".
    try {
      await this.prisma.eventReminderDelivery.create({
        data: claim,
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
      sent = await this.mailer.sendReminder(event, toEmail, item);
    } catch (err: unknown) {
      this.logger.error(
        `Reminder send threw: ${err instanceof Error ? err.name : 'unknown'}`,
      );
    }

    if (!sent) {
      // Release the claim so the next tick retries this reminder.
      await this.prisma.eventReminderDelivery.deleteMany({
        where: claim,
      });
      return 'failed';
    }
    return 'sent';
  }
}
