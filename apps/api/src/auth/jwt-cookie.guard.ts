import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { PrismaService } from '../prisma/prisma.service';
import type { RequestWithUser } from './auth.types';
import { jwtSecret } from './jwt-secret';
import { sessionCookieName } from './session-cookie';

type CookiesRequest = RequestWithUser & { cookies: Record<string, string> };

/**
 * Server-side authentication for every protected route.
 *
 * 1. The signed cookie must verify (HS256 only, so "alg: none" and algorithm
 *    confusion are refused).
 * 2. The user it names must still exist. That is what makes account deletion,
 *    and the nightly demo wipe, end sessions immediately instead of leaving a
 *    valid-looking token behind for up to seven days.
 *
 * Nothing about the token or the user is ever logged here.
 */
@Injectable()
export class JwtCookieGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<CookiesRequest>();

    const token: unknown = req.cookies?.[sessionCookieName()];
    if (typeof token !== 'string' || !token) {
      throw new UnauthorizedException('Missing auth cookie');
    }

    let sub: unknown;
    try {
      const decoded: string | JwtPayload = jwt.verify(token, jwtSecret(), {
        algorithms: ['HS256'],
      });
      sub = typeof decoded === 'object' ? decoded.sub : undefined;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    if (typeof sub !== 'string' || !sub) {
      throw new UnauthorizedException('Invalid token payload');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: sub },
      select: { id: true, email: true, name: true, isDemo: true },
    });
    if (!user) throw new UnauthorizedException('Account no longer exists');

    req.user = {
      sub: user.id,
      email: user.email,
      name: user.name ?? undefined,
      isDemo: user.isDemo,
    };
    return true;
  }
}
