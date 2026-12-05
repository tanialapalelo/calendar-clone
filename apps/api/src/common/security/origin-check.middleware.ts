import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie authentication, on top of SameSite=Lax.
 *
 * A browser always tells the server where a state-changing request came from
 * (Origin, or Sec-Fetch-Site on the rare request without one). So:
 *   - an Origin that is not on the allow-list is refused,
 *   - a request that says it is cross-site is refused,
 *   - requests with neither header are not browser form or fetch traffic
 *     (curl, tests, server-to-server) and cannot be CSRF, so they pass.
 * Reads are never blocked: they must not change anything.
 */
export function originCheck(allowedOrigins: string[]) {
  const allowed = new Set(
    allowedOrigins.map((o) => o.trim().replace(/\/$/, '')),
  );

  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.headers.origin;
    if (typeof origin === 'string') {
      if (allowed.has(origin.replace(/\/$/, ''))) return next();
      res.status(403).json({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Origin not allowed',
      });
      return;
    }

    if (req.headers['sec-fetch-site'] === 'cross-site') {
      res.status(403).json({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Cross-site request refused',
      });
      return;
    }

    next();
  };
}
