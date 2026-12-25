import { Module } from '@nestjs/common';
import { CalendarsModule } from '../calendars/calendars.module';
import { EventsModule } from '../events/events.module';
import {
  BookingPagesController,
  PublicBookingController,
} from './booking.controller';
import { BookingService } from './booking.service';

@Module({
  imports: [EventsModule, CalendarsModule],
  controllers: [BookingPagesController, PublicBookingController],
  providers: [BookingService],
})
export class BookingModule {}
