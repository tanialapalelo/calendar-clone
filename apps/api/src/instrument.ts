/**
 * Sentry instrumentation: must be imported at the very top of main.ts BEFORE
 * any other import so Sentry can patch Node.js core modules.
 *
 * Error reporting is optional. Without SENTRY_DSN nothing is sent anywhere and
 * errors only appear in the structured logs. With it, every event passes
 * through scrubSentryEvent first, so no request data or personal data leaves
 * the server.
 */
import * as Sentry from '@sentry/node';
import { scrubSentryEvent } from './common/logging/sentry-scrub';

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV ?? 'development',
  release: process.env.APP_VERSION,
  enabled: !!process.env.SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,

  // Never attach IP addresses, cookies or user data.
  sendDefaultPii: false,
  beforeSend: (event) => scrubSentryEvent(event),
  // Console breadcrumbs repeat log lines; HTTP ones repeat outbound URLs.
  beforeBreadcrumb: (crumb) =>
    crumb.category === 'console' || crumb.category === 'http' ? null : crumb,
});
