import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { RequestWithUser } from '../auth/auth.types';
import { JwtCookieGuard } from '../auth/jwt-cookie.guard';
import { BookingService } from './booking.service';
import {
  BookDto,
  CreateScheduleDto,
  UpdateScheduleDto,
} from './dto/booking.dto';

@Controller('booking-pages')
@UseGuards(JwtCookieGuard)
export class BookingPagesController {
  constructor(private readonly booking: BookingService) {}

  @Get()
  list(@Req() req: RequestWithUser) {
    return this.booking.list(req.user!.sub);
  }

  @Post()
  create(@Req() req: RequestWithUser, @Body() dto: CreateScheduleDto) {
    return this.booking.create(req.user!.sub, dto);
  }

  @Patch(':id')
  update(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateScheduleDto,
  ) {
    return this.booking.update(req.user!.sub, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.booking.remove(req.user!.sub, id);
  }
}

const MAX_SLOT_WINDOW_MS = 45 * 86_400_000;

/** Public: no account needed. The address of the page is the only key. */
@Controller('booking')
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class PublicBookingController {
  constructor(private readonly booking: BookingService) {}

  @Get(':slug')
  @Header('Cache-Control', 'no-store')
  details(@Param('slug') slug: string) {
    return this.booking.details(slug);
  }

  @Get(':slug/slots')
  @Header('Cache-Control', 'no-store')
  slots(
    @Param('slug') slug: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const start = new Date(String(from));
    const end = new Date(String(to));
    const length = end.getTime() - start.getTime();
    if (!(length > 0 && length <= MAX_SLOT_WINDOW_MS))
      throw new BadRequestException('Invalid from/to');
    return this.booking.slots(slug, start, end);
  }

  /** Sends two emails, so it is limited much harder than reading. */
  @Post(':slug')
  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  book(@Param('slug') slug: string, @Body() dto: BookDto) {
    return this.booking.book(slug, dto);
  }
}
