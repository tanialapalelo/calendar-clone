import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomBytes, timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { JwtCookieGuard } from './jwt-cookie.guard';
import type { AuthUser } from './auth.types';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { DemoDto } from './dto/demo.dto';
import {
  DEMO_SESSION_TTL_MS,
  SESSION_TTL_MS,
  sessionCookieName,
  sessionCookieOptions,
} from './session-cookie';
import { frontendUrl, intFromEnv } from '../common/config/urls';
import { GlobalLimiter } from '../common/rate-limit/global-limiter.service';
import { PrismaService } from '../prisma/prisma.service';

const STATE_COOKIE = 'oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const HOUR_MS = 60 * 60 * 1000;

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    private readonly limiter: GlobalLimiter,
  ) {}

  // The state cookie only has to survive the round trip to Google and back,
  // and Google's redirect is a top-level navigation, so Lax is enough.
  private stateCookieOptions(maxAge?: number) {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: process.env.NODE_ENV === 'production',
      path: '/v1/auth/google/callback',
      ...(typeof maxAge === 'number' ? { maxAge } : {}),
    };
  }

  @Get('google/start')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  googleStart(@Res() res: Response) {
    // Cryptographically random, URL-safe state
    const state = randomBytes(32).toString('base64url');
    res.cookie(STATE_COOKIE, state, this.stateCookieOptions(STATE_TTL_MS));
    return res.redirect(this.auth.getGoogleAuthUrl(state));
  }

  @Get('google/callback')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') googleError: string | undefined,
    @Req() req: Request & { cookies: Record<string, string> },
    @Res() res: Response,
  ) {
    const fail = (reason: string) =>
      res.redirect(`${frontendUrl()}/login?error=${reason}`);

    const expected =
      typeof req.cookies?.[STATE_COOKIE] === 'string'
        ? req.cookies[STATE_COOKIE]
        : undefined;

    // One-shot: clear the state cookie so it can't be replayed
    res.clearCookie(STATE_COOKIE, this.stateCookieOptions());

    if (googleError) return fail('cancelled'); // user said no at Google
    if (typeof code !== 'string' || !code) return fail('signin_failed');
    if (typeof state !== 'string' || !expected || !safeEqual(expected, state)) {
      return fail('signin_failed');
    }

    try {
      const { jwt } = await this.auth.handleGoogleCallback(code);
      // The API and the web app share one host, so the API sets the session
      // cookie itself. The token never appears in a URL.
      res.cookie(
        sessionCookieName(),
        jwt,
        sessionCookieOptions(SESSION_TTL_MS),
      );
      return res.redirect(`${frontendUrl()}/`);
    } catch (err: unknown) {
      // Log the error type only: messages from Google can carry account details.
      this.logger.warn(
        `google sign-in failed: ${err instanceof Error ? err.name : 'unknown'}`,
      );
      return fail('signin_failed');
    }
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(sessionCookieName(), sessionCookieOptions());
    return { ok: true };
  }

  @Get('me')
  @UseGuards(JwtCookieGuard)
  me(@Req() req: Request & { user?: AuthUser }) {
    return { ok: true, user: req.user };
  }

  /**
   * Starts a private demo session. Every call creates a new account, so it is
   * an abuse target: limited per IP by the throttler, and globally here (how
   * many per hour, and how many may exist at once). Always POST, so a link
   * preview or a crawler can never create accounts by merely fetching a URL.
   */
  @Post('demo')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: HOUR_MS } })
  async demoLogin(
    @Body() dto: DemoDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const perHour = intFromEnv('DEMO_MAX_PER_HOUR', 120);
    const maxActive = intFromEnv('DEMO_MAX_ACTIVE', 500);

    const active = await this.prisma.user.count({ where: { isDemo: true } });
    if (
      active >= maxActive ||
      !this.limiter.take('demo-create', perHour, HOUR_MS)
    ) {
      throw new HttpException(
        'The demo is busy right now. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const { jwt } = await this.auth.createDemoSession(dto.timeZone);
    res.cookie(
      sessionCookieName(),
      jwt,
      sessionCookieOptions(DEMO_SESSION_TTL_MS),
    );
    res.setHeader('Cache-Control', 'no-store');
    return { ok: true };
  }

  /** Permanently deletes the signed-in account and its data. */
  @Delete('account')
  @UseGuards(JwtCookieGuard)
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: HOUR_MS } })
  async deleteAccount(
    @Req() req: Request & { user?: AuthUser },
    @Body() _dto: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.deleteAccount(req.user!.sub);
    res.clearCookie(sessionCookieName(), sessionCookieOptions());
  }
}
