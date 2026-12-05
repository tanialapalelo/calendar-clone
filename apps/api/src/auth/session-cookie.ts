import type { CookieOptions } from 'express';

const isProduction = () => process.env.NODE_ENV === 'production';

/**
 * Name of the session cookie. In production it carries the `__Host-` prefix,
 * which makes browsers refuse the cookie unless it is Secure, has Path=/ and
 * no Domain. That stops a sibling subdomain (another app on the same parent
 * domain) from planting or overwriting this cookie.
 */
export function sessionCookieName(): string {
  return (
    process.env.COOKIE_NAME ||
    (isProduction() ? '__Host-calendar-session' : 'access_token')
  );
}

/** Options for the session cookie. Host-only (no Domain), HttpOnly, SameSite=Lax. */
export function sessionCookieOptions(maxAgeMs?: number): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction(),
    path: '/',
    ...(typeof maxAgeMs === 'number' ? { maxAge: maxAgeMs } : {}),
  };
}

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEMO_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
