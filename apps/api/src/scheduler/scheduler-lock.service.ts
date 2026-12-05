import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Lease lock for background jobs, kept in Postgres so it holds across
 * overlapping runs, several API processes, and restarts.
 *
 * A lock is a row {name, owner, lockedUntil}. Acquiring is one atomic upsert
 * that only succeeds when no row exists or the old lease has expired, so a
 * process that crashed while holding the lock blocks nobody for longer than
 * its lease. Release only removes a row this process still owns.
 */
@Injectable()
export class SchedulerLockService {
  /** Identifies this process, so it can only release what it acquired. */
  private readonly owner = randomUUID();

  constructor(private readonly prisma: PrismaService) {}

  async tryAcquire(name: string, leaseMs: number): Promise<boolean> {
    const lockedUntil = new Date(Date.now() + leaseMs);
    const rows = await this.prisma.$queryRaw<{ name: string }[]>`
      INSERT INTO "SchedulerLock" ("name", "owner", "lockedUntil")
      VALUES (${name}, ${this.owner}, ${lockedUntil})
      ON CONFLICT ("name") DO UPDATE
        SET "owner" = EXCLUDED."owner", "lockedUntil" = EXCLUDED."lockedUntil"
        WHERE "SchedulerLock"."lockedUntil" < (now() AT TIME ZONE 'UTC')
      RETURNING "name"`;
    return rows.length === 1;
  }

  async release(name: string): Promise<void> {
    await this.prisma.schedulerLock.deleteMany({
      where: { name, owner: this.owner },
    });
  }

  /** Runs fn only if the lock is free, and always releases it. */
  async runExclusive<T>(
    name: string,
    leaseMs: number,
    fn: () => Promise<T>,
  ): Promise<{ ran: true; value: T } | { ran: false }> {
    if (!(await this.tryAcquire(name, leaseMs))) return { ran: false };
    try {
      return { ran: true, value: await fn() };
    } finally {
      await this.release(name);
    }
  }
}
