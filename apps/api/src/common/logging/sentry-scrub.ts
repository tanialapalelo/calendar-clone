import type { ErrorEvent } from '@sentry/node';
import { sanitizePath } from '../security/sanitize-path';

/**
 * Last stop before an error report leaves the server: removes anything that
 * could identify a person. Request bodies, headers, cookies and query strings
 * go (they carry event text, guest addresses and session cookies), the URL is
 * cut down to a route, and database error messages are replaced because Prisma
 * copies the submitted values into them.
 */
export function scrubSentryEvent(event: ErrorEvent): ErrorEvent | null {
  delete event.user;
  delete event.server_name;

  const req = event.request;
  if (req) {
    delete req.cookies;
    delete req.headers;
    delete req.data;
    delete req.query_string;
    if (typeof req.url === 'string') req.url = scrubUrl(req.url);
  }

  for (const v of event.exception?.values ?? []) {
    if (v.type?.startsWith('PrismaClient')) {
      v.value = '[database error message removed]';
    }
  }
  return event;
}

function scrubUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${sanitizePath(u.pathname)}`;
  } catch {
    return sanitizePath(url);
  }
}
