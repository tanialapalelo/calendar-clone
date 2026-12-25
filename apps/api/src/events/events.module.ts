import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CalendarsModule } from '../calendars/calendars.module';
import { MailerModule } from '../mailer/mailer.module';
import {
  EventsController,
  FreeBusyController,
  InvitationsController,
  TrashController,
} from './events.controller';
import { EventsService } from './events.service';
import { FeedsController } from './feeds.controller';
import { GuestsService } from './guests.service';
import { TrashCleanupService } from './trash-cleanup.service';

@Module({
  imports: [PrismaModule, CalendarsModule, MailerModule],
  controllers: [
    EventsController,
    TrashController,
    FreeBusyController,
    InvitationsController,
    FeedsController,
  ],
  providers: [EventsService, GuestsService, TrashCleanupService],
  exports: [EventsService, GuestsService],
})
export class EventsModule {}
