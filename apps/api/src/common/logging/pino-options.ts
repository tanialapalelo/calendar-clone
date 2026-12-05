import type { IncomingMessage, ServerResponse } from 'http';
import type { Options } from 'pino-http';
import { sanitizePath } from '../security/sanitize-path';

/**
 * Structured request logging: JSON in production, pretty in development.
 *
 * A request log line carries the request id, the method, a route-level path
 * (no query string, no invitation token) and the status. It never carries
 * headers, cookies, bodies, client addresses or user agents. Those are
 * personal data, and the web server's access log already covers the
 * operational need for addresses.
 */
export function pinoHttpOptions(): Options {
  const production = process.env.NODE_ENV === 'production';
  return {
    genReqId: (req: IncomingMessage & { id?: string }) => req.id ?? '',
    serializers: {
      req: (req: IncomingMessage & { id?: string }) => ({
        id: req.id,
        method: req.method,
        url: sanitizePath(req.url),
      }),
      res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
      err: (err: Error) => ({ type: err.name }),
    },
    // Belt and braces: even if a serializer is changed later, these never print.
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
      ],
      censor: '[redacted]',
    },
    autoLogging: {
      ignore: (req: IncomingMessage) =>
        req.url?.startsWith('/v1/health') ?? false,
    },
    transport: production
      ? undefined
      : {
          target: 'pino-pretty',
          options: { colorize: true, singleLine: true },
        },
    level: process.env.LOG_LEVEL ?? (production ? 'info' : 'debug'),
  };
}
