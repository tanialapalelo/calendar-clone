import { NextResponse, type NextRequest } from 'next/server';

/**
 * Sets a Content-Security-Policy with a fresh nonce on every page request.
 *
 * Scripts: only the app's own files and scripts that carry the nonce (Next
 * adds it to its own scripts by itself; layout.tsx adds it to the one inline
 * theme script). 'strict-dynamic' lets those trusted scripts load the rest.
 * Because the nonce is per request, pages are rendered per request too.
 *
 * Styles: <style> elements need the nonce. Inline style="..." attributes are
 * allowed separately, because the UI uses them for dynamic colours and they
 * cannot run script.
 *
 * Network: pages may only call their own origin, plus OpenStreetMap's search
 * service, which the location field uses for suggestions.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' https://nominatim.openstreetmap.org${dev ? ' ws:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!api|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
