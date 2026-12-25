import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CalendarsService } from './calendars.service';
import { JwtCookieGuard } from '../auth/jwt-cookie.guard';
import type { RequestWithUser } from '../auth/auth.types';
import { CreateCalendarDto } from './dto/create-calendar.dto';
import { UpdateCalendarDto } from './dto/update-calendar.dto';
import { ChangeShareDto, ShareCalendarDto } from './dto/share-calendar.dto';

@Controller('calendars')
@UseGuards(JwtCookieGuard)
export class CalendarsController {
  constructor(private readonly calendars: CalendarsService) {}

  /** GET /v1/calendars — list all calendars for the current user */
  @Get()
  async list(@Req() req: RequestWithUser) {
    const userId = req.user!.sub;
    try {
      // Ensure default calendar exists for the user. If the user record is missing
      // (possible with stale auth cookie), surface a safe empty list instead of
      // throwing an internal/top-level error we display to users.
      await this.calendars.ensureDefaultCalendar(userId);
    } catch (err: unknown) {
      // If the user truly doesn't exist return an empty list so the UI can handle
      // unauthenticated state gracefully. Re-throw other unexpected errors.
      // (NotFoundException uses message 'User not found')
      if (
        typeof err === 'object' &&
        err !== null &&
        'message' in err &&
        (err as { message?: unknown }).message === 'User not found'
      ) {
        return [];
      }
      throw err;
    }

    return this.calendars.listForUser(userId);
  }

  // ── Shared with me ─────────────────────────────────────────────────

  @Get('offers')
  offers(@Req() req: RequestWithUser) {
    return this.calendars.offers(req.user!.email);
  }

  @Post('offers/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  accept(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.calendars.acceptOffer(req.user!.email, id);
  }

  /** Declines an offer, or removes a shared calendar from the list. */
  @Delete('offers/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  leave(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.calendars.leave(req.user!.email, id);
  }

  // ── Sharing my calendar ────────────────────────────────────────────

  @Get(':id/shares')
  shares(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.calendars.listShares(req.user!.sub, id);
  }

  @Post(':id/shares')
  @Throttle({ default: { limit: 30, ttl: 60 * 60_000 } })
  share(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: ShareCalendarDto,
  ) {
    return this.calendars.share(req.user!.sub, id, dto.email, dto.role);
  }

  @Patch(':id/shares/:shareId')
  changeShare(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Param('shareId') shareId: string,
    @Body() dto: ChangeShareDto,
  ) {
    return this.calendars.changeShare(req.user!.sub, id, shareId, dto.role);
  }

  @Delete(':id/shares/:shareId')
  @HttpCode(HttpStatus.NO_CONTENT)
  unshare(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Param('shareId') shareId: string,
  ) {
    return this.calendars.unshare(req.user!.sub, id, shareId);
  }

  // ── Secret iCal address ────────────────────────────────────────────

  @Get(':id/feed')
  @Header('Cache-Control', 'no-store')
  feed(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.calendars.feed(req.user!.sub, id);
  }

  @Post(':id/feed')
  @Header('Cache-Control', 'no-store')
  resetFeed(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.calendars.resetFeed(req.user!.sub, id);
  }

  @Delete(':id/feed')
  @HttpCode(HttpStatus.NO_CONTENT)
  disableFeed(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.calendars.disableFeed(req.user!.sub, id);
  }

  /** GET /v1/calendars/:id — get a single calendar */
  @Get(':id')
  get(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.calendars.getForUser(req.user!.sub, id);
  }

  /** POST /v1/calendars — create a new calendar */
  @Post()
  create(@Req() req: RequestWithUser, @Body() dto: CreateCalendarDto) {
    return this.calendars.createForUser(req.user!.sub, dto);
  }

  /** PATCH /v1/calendars/:id — rename or recolor a calendar */
  @Patch(':id')
  update(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateCalendarDto,
  ) {
    return this.calendars.updateForUser(req.user!.sub, id, dto);
  }

  /** DELETE /v1/calendars/:id — delete a calendar and all its events */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.calendars.deleteForUser(req.user!.sub, id);
  }
}
