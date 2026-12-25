import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { schedulerEnabled } from '../scheduler/scheduler-config';
import { SchedulerLockService } from '../scheduler/scheduler-lock.service';
import { EventsService } from './events.service';

/** Deletes events for good once they have been in the trash for 30 days. */
@Injectable()
export class TrashCleanupService {
  private readonly logger = new Logger(TrashCleanupService.name);

  constructor(
    private readonly events: EventsService,
    private readonly locks: SchedulerLockService,
  ) {}

  @Cron('45 3 * * *', { name: 'trash-purge', timeZone: 'UTC' })
  async run(): Promise<void> {
    if (!schedulerEnabled()) return;
    try {
      const result = await this.locks.runExclusive('trash-purge', 600_000, () =>
        this.events.purgeExpired(),
      );
      if (result.ran && result.value > 0)
        this.logger.log(`purged ${result.value} event(s) from the trash`);
    } catch (err: unknown) {
      this.logger.error(
        `trash purge failed: ${err instanceof Error ? err.name : 'unknown'}`,
      );
    }
  }
}
