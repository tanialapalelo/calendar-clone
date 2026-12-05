import { Module } from '@nestjs/common';
import { DemoCleanupService } from './demo-cleanup.service';

@Module({
  providers: [DemoCleanupService],
  exports: [DemoCleanupService],
})
export class DemoModule {}
