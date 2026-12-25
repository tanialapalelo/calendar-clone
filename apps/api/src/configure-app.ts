import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { allowedOrigins, trustProxyHops } from './common/config/urls';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { NoNullBytesPipe } from './common/pipes/no-null-bytes.pipe';
import { originCheck } from './common/security/origin-check.middleware';

/**
 * Everything that makes the HTTP surface safe, in one place so main.ts and the
 * end-to-end tests run exactly the same configuration.
 */
export function configureApp(app: NestExpressApplication): void {
  // nginx is the one proxy in front, and it sets X-Forwarded-For to the real
  // visitor address, so trust exactly one hop. That makes req.ip the visitor
  // (not the proxy), which the per-IP rate limits depend on.
  app.set('trust proxy', trustProxyHops());
  app.disable('x-powered-by');

  // The API only returns JSON: it needs no scripts, frames or subresources.
  // HSTS is sent by nginx, which terminates TLS.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      strictTransportSecurity: false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.use(cookieParser());
  // CSRF defence for cookie auth: refuse state-changing requests whose Origin
  // is not ours. Runs before any route or guard.
  app.use(originCheck(allowedOrigins()));

  app.useGlobalPipes(
    new NoNullBytesPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.setGlobalPrefix('v1');

  const origins = allowedOrigins();
  app.enableCors({
    origin: (
      origin: string | undefined,
      cb: (err: Error | null, allow?: boolean) => void,
    ) => cb(null, !origin || origins.includes(origin)),
    credentials: true,
  });
}
