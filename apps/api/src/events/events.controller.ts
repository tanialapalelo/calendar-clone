import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { JwtCookieGuard } from '../auth/jwt-cookie.guard';
import { EventsService } from './events.service';
import { CreateEventDto } from './dto/create-event.dto';
import type { RequestWithUser } from '../auth/auth.types';
import { UpdateEventDto } from './dto/update-event.dto';
import { CreateInvitationsDto } from './dto/create-invitations.dto';
import { RsvpDto } from './dto/rsvp.dto';
import { FreeBusyDto } from './dto/free-busy.dto';
import { ImportEventsDto } from './dto/import-events.dto';
import { MAX_YEAR, MIN_YEAR } from './dto/validators';
import { GuestsService } from './guests.service';
import { parseScope } from './recurrence/scope';

/** 366 days covers a full leap year (needed by the year view). */
const MAX_WINDOW_DAYS = 366;

/**
 * Repeating events are expanded in memory, so the window has to be bounded in
 * length and has to be somewhere sensible in time.
 */
function parseWindow(from?: string, to?: string): { from: Date; to: Date } {
  if (!from || !to) throw new BadRequestException('from and to are required');
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()))
    throw new BadRequestException('Invalid from/to');
  if (end <= start) throw new BadRequestException('to must be after from');
  if (
    start.getUTCFullYear() < MIN_YEAR - 1 ||
    end.getUTCFullYear() > MAX_YEAR + 1
  )
    throw new BadRequestException('from/to is out of range');
  if (end.getTime() - start.getTime() > MAX_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    throw new BadRequestException(
      `Date range too large (max ${MAX_WINDOW_DAYS} days)`,
    );
  return { from: start, to: end };
}

@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  @UseGuards(JwtCookieGuard)
  async list(
    @Req() req: RequestWithUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const window = parseWindow(from, to);
    return this.events.listForUser(req.user!.sub, window.from, window.to);
  }

  @Post()
  @UseGuards(JwtCookieGuard)
  async create(@Req() req: RequestWithUser, @Body() dto: CreateEventDto) {
    const userId = req.user!.sub;
    return this.events.createForUser(userId, dto);
  }

  @Get('search')
  @UseGuards(JwtCookieGuard)
  async search(@Req() req: RequestWithUser, @Query('q') q?: string) {
    return this.events.searchForUser(req.user!.sub, q ?? '');
  }

  /** The same event wherever a repeating one is now or next. */
  @Get(':id/next')
  @UseGuards(JwtCookieGuard)
  async next(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.events.nextOccurrence(req.user!.sub, id);
  }

  /** Events from an .ics file, in batches. */
  @Post('import')
  @HttpCode(200)
  @UseGuards(JwtCookieGuard)
  async import(@Req() req: RequestWithUser, @Body() dto: ImportEventsDto) {
    return this.events.importForUser(req.user!.sub, dto.events);
  }

  @Post(':id/rsvp')
  @HttpCode(200)
  @UseGuards(JwtCookieGuard)
  async rsvp(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: RsvpDto,
  ) {
    return this.events.rsvpForUser(req.user!.sub, id, dto.rsvp);
  }

  /** Undo a delete: an event from the trash, or one occurrence of a series. */
  @Post(':id/restore')
  @HttpCode(200)
  @UseGuards(JwtCookieGuard)
  async restore(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.events.restoreForUser(req.user!.sub, id);
  }

  @Get(':id')
  @UseGuards(JwtCookieGuard)
  async getOne(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.events.getForUser(req.user!.sub, id);
  }

  @Patch(':id')
  @UseGuards(JwtCookieGuard)
  async update(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateEventDto,
    @Query('scope') scope?: string,
  ) {
    const userId = req.user!.sub;
    return this.events.updateForUser(userId, id, dto, parseScope(scope));
  }

  @Delete(':id')
  @UseGuards(JwtCookieGuard)
  async delete(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('scope') scope?: string,
    @Query('notify') notify?: string,
  ) {
    return this.events.deleteForUser(
      req.user!.sub,
      id,
      parseScope(scope),
      notify !== 'false',
    );
  }

  /** Emails real people: capped per IP here, per user and globally in the service. */
  @Post(':id/invitations')
  @UseGuards(JwtCookieGuard)
  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  async createInvitations(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: CreateInvitationsDto,
  ) {
    return this.events.createInvitations(req.user!.sub, id, dto.emails);
  }
}

/** Deleted events, kept for 30 days. */
@Controller('trash')
@UseGuards(JwtCookieGuard)
export class TrashController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(@Req() req: RequestWithUser) {
    return this.events.listTrash(req.user!.sub);
  }

  @Delete()
  async empty(@Req() req: RequestWithUser) {
    return { deleted: await this.events.purgeTrash(req.user!.sub) };
  }

  @Delete(':id')
  async purge(@Req() req: RequestWithUser, @Param('id') id: string) {
    return { deleted: await this.events.purgeTrash(req.user!.sub, id) };
  }
}

/** When other people are busy. A POST, so addresses never end up in a URL. */
@Controller('freebusy')
@UseGuards(JwtCookieGuard)
export class FreeBusyController {
  constructor(private readonly events: EventsService) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  freeBusy(@Req() req: RequestWithUser, @Body() dto: FreeBusyDto) {
    const window = parseWindow(dto.from, dto.to);
    return this.events.freeBusy(
      req.user!.sub,
      dto.emails,
      window.from,
      window.to,
      dto.excludeEventId,
    );
  }
}

// Public routes: the unguessable token is the credential, so guessing is rate limited.
@Controller('invitations')
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class InvitationsController {
  constructor(private readonly guests: GuestsService) {}

  @Get(':token')
  async details(
    @Param('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.guests.invitationDetails(token);
  }

  @Post(':token/rsvp')
  @HttpCode(200)
  async rsvp(@Param('token') token: string, @Body() dto: RsvpDto) {
    return this.guests.rsvpByToken(token, dto.rsvp);
  }

  @Get(':token/ics')
  async getIcs(@Param('token') token: string, @Res() res: Response) {
    // Serve a simple ICS file for the invitation token
    const ics = await this.guests.getIcsForToken(token);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="invite.ics"`);
    res.send(ics);
  }
}
