/**
 * Makes a request URL safe to log or to attach to an error report.
 *
 * Query strings can carry search terms and dates, and invitation links carry a
 * bearer token in the path, so both are removed. What is left identifies the
 * route, which is all a log line or an error report needs.
 */
export function sanitizePath(url: string | undefined): string {
  if (!url) return '';
  const path = url.split('?')[0] ?? '';
  return path.replace(/(\/invitations\/)[^/]+/, '$1:token');
}
