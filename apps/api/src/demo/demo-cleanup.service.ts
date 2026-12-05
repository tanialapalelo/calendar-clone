import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { SchedulerLockService } from '../scheduler/scheduler-lock.service';
import { schedulerEnabled } from '../scheduler/scheduler-config';
import { intFromEnv } from '../common/config/urls';

const HOUR_MS = 60 * 60 * 1000;
const LEASE_MS = 10 * 60_000;
/** The nightly wipe leaves accounts younger than this alone, so nobody is cut off mid-use. */
const NIGHTLY_GRACE_MS = HOUR_MS;

/**
 * Keeps demo accounts temporary.
 *
 *  - Nightly (03:30 UTC): delete every demo account older than an hour.
 *  - Hourly and at startup: delete any demo account older than the hard
 *    maximum age (DEMO_MAX_AGE_HOURS, default 24). This catches a missed
 *    night, for example when the server was down at 03:30.
 *
 * Both only ever run `deleteMany` on a cutoff, so repeating them, or running
 * them on two processes at once, is harmless; the lease lock additionally keeps
 * a run to one place. Real accounts are never matched (isDemo = true).
 */
@Injectable()
export class DemoCleanupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoCleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: SchedulerLockService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    void this.runCatchUp();
  }

  @Cron('30 3 * * *', { name: 'demo-wipe', timeZone: 'UTC' })
  async scheduledNightlyWipe(): Promise<void> {
    await this.runNightlyWipe();
  }

  @Cron('15 * * * *', { name: 'demo-expire', timeZone: 'UTC' })
  async scheduledCatchUp(): Promise<void> {
    await this.runCatchUp();
  }

  async runNightlyWipe(): Promise<void> {
    await this.guarded('demo-wipe', () =>
      this.wipe(new Date(Date.now() - NIGHTLY_GRACE_MS)),
    );
  }

  async runCatchUp(): Promise<void> {
    const maxAgeMs = intFromEnv('DEMO_MAX_AGE_HOURS', 24) * HOUR_MS;
    await this.guarded('demo-expire', () =>
      this.wipe(new Date(Date.now() - maxAgeMs)),
    );
  }

  /** Deletes demo accounts created before `olderThan`. Returns how many went. */
  async wipe(olderThan: Date): Promise<number> {
    const { count } = await this.prisma.user.deleteMany({
      where: { isDemo: true, createdAt: { lt: olderThan } },
    });
    return count;
  }

  private async guarded(
    lockName: string,
    job: () => Promise<number>,
  ): Promise<void> {
    if (!schedulerEnabled()) return;
    try {
      const result = await this.locks.runExclusive(lockName, LEASE_MS, job);
      if (result.ran && result.value > 0) {
        this.logger.log(`removed ${result.value} demo account(s)`);
      }
    } catch (err: unknown) {
      this.logger.error(
        `demo cleanup failed: ${err instanceof Error ? err.name : 'unknown'}`,
      );
    }
  }
}
