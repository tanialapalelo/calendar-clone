import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { demoEvents } from '../demo/demo-seed';
import { jwtSecret } from './jwt-secret';

type GoogleProfile = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
};

/** Reserved top-level domain: no real mailbox can ever exist here. */
export const DEMO_EMAIL_DOMAIN = 'demo.invalid';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private oauth = new OAuth2Client({
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: process.env.GOOGLE_REDIRECT_URI,
  });

  constructor(private readonly prisma: PrismaService) {}

  /** Build the consent URL with a server-issued `state` for CSRF protection. */
  getGoogleAuthUrl(state: string): string {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_REDIRECT_URI) {
      throw new Error('Missing GOOGLE_CLIENT_ID or GOOGLE_REDIRECT_URI');
    }
    return this.oauth.generateAuthUrl({
      // No offline access: the app never calls Google again after sign-in,
      // so it must not hold a refresh token.
      scope: ['openid', 'email', 'profile'],
      prompt: 'select_account',
      state,
    });
  }

  /** Exchanges the Google code, upserts the user, returns a signed session token. */
  async handleGoogleCallback(code: string) {
    const { tokens } = await this.oauth.getToken(code);
    if (!tokens.id_token)
      throw new UnauthorizedException('Missing id_token from Google');

    const ticket = await this.oauth.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload() as GoogleProfile | undefined;
    if (!payload?.sub)
      throw new UnauthorizedException('Invalid Google token payload');

    const googleSub = payload.sub;
    const name = payload.name ?? null;

    // Only trust the email if Google says it's verified.
    // Otherwise we keep the user but never expose a real email we can't trust.
    const verifiedEmail =
      payload.email && payload.email_verified === true
        ? payload.email.toLowerCase()
        : null;

    const user = await this.prisma.user.upsert({
      where: { googleSub },
      create: {
        googleSub,
        email: verifiedEmail ?? `google-${googleSub}@no-email.local`,
        name,
      },
      update: {
        ...(verifiedEmail ? { email: verifiedEmail } : {}),
        ...(name ? { name } : {}),
      },
    });

    return {
      user,
      jwt: this.signSession(user.id, user.email, user.name, '7d'),
    };
  }

  /**
   * Creates a brand-new demo account for one visit: its own user, its own
   * calendar and some sample events. Nothing is shared between visitors, the
   * address is unroutable, and the nightly wipe removes it.
   */
  async createDemoSession(timeZone = 'UTC') {
    const email = `demo-${randomBytes(9).toString('hex')}@${DEMO_EMAIL_DOMAIN}`;
    const now = new Date();

    const user = await this.prisma.user.create({
      data: {
        email,
        name: 'Demo User',
        isDemo: true,
        calendars: {
          create: {
            name: 'Personal',
            color: '#0B57D0',
            events: {
              create: demoEvents(now, timeZone).map((e) => ({
                title: e.title,
                startAt: e.startAt,
                endAt: e.endAt,
                allDay: false,
                color: e.color,
                location: e.location,
                timeZone,
              })),
            },
          },
        },
      },
    });

    return {
      user,
      jwt: this.signSession(user.id, user.email, user.name, '1d'),
    };
  }

  /**
   * Deletes the account and everything that identifies it: the user row
   * cascades to calendars, events, reminders, exceptions and attendees. The
   * address is also removed from invitations and guest lists on events that
   * belong to other people, because that is personal data too.
   */
  async deleteAccount(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!user) return; // already gone: deleting twice is not an error

    await this.prisma.$transaction([
      this.prisma.invitation.deleteMany({ where: { email: user.email } }),
      this.prisma.eventAttendee.deleteMany({ where: { email: user.email } }),
      this.prisma.calendarShare.deleteMany({ where: { email: user.email } }),
      this.prisma.event.updateMany({
        where: { bookedBy: user.email },
        data: { bookedBy: null },
      }),
      // A column older versions kept guests in. Nothing reads it any more.
      this.prisma.$executeRaw`UPDATE "Event" SET "guests" = NULL
        WHERE position(${user.email.toLowerCase()} in lower("guests"::text)) > 0`,
      this.prisma.user.delete({ where: { id: userId } }),
    ]);
    this.logger.log('account deleted');
  }

  private signSession(
    id: string,
    email: string,
    name: string | null,
    expiresIn: '7d' | '1d',
  ): string {
    return jwt.sign({ sub: id, email, name: name ?? undefined }, jwtSecret(), {
      algorithm: 'HS256',
      expiresIn,
    });
  }
}
