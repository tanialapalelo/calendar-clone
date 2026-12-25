import {
  Controller,
  Get,
  Header,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { RequestWithUser } from '../auth/auth.types';
import { JwtCookieGuard } from '../auth/jwt-cookie.guard';
import { CalendarsService } from '../calendars/calendars.service';
import { GlobalLimiter } from '../common/rate-limit/global-limiter.service';
import { EventsService } from './events.service';
import { buildIcs } from './ical';

/** Calendars as .ics: a download for the owner, and a secret address other apps can follow. */
@Controller()
export class FeedsController {
  constructor(
    private readonly events: EventsService,
    private readonly calendars: CalendarsService,
    private readonly limiter: GlobalLimiter,
  ) {}

  @Get('calendars/:id/export.ics')
  @UseGuards(JwtCookieGuard)
  @Header('Cache-Control', 'no-store')
  async export(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const calendar = await this.calendars.ownedBy(req.user!.sub, id);
    const ics = buildIcs(await this.events.icsSources([calendar.id]), {
      name: calendar.name,
    });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="calendar.ics"');
    res.send(ics);
  }

  /** Public: the unguessable token in the address is the credential. */
  @Get('feeds/:token/calendar.ics')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  async feed(@Param('token') token: string, @Res() res: Response) {
    const calendar = await this.calendars.byFeedToken(token);
    if (!calendar) throw new NotFoundException('Feed not found');
    // Apps ask a few times a day. Writing a large calendar is real work.
    if (!this.limiter.take(`feed:${calendar.id}`, 60, 60 * 60_000))
      throw new HttpException(
        'This calendar was asked for too often. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const ics = buildIcs(await this.events.icsSources([calendar.id]), {
      name: calendar.name,
    });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.send(ics);
  }
}
