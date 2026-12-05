/** Public address of the web app, no trailing slash. Used in redirects and email links. */
export function frontendUrl(): string {
  return (process.env.FRONTEND_URL ?? 'http://localhost:3000').replace(
    /\/+$/,
    '',
  );
}

/** Browser origins allowed to call state-changing endpoints (comma separated). */
export function allowedOrigins(): string[] {
  return (process.env.WEB_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

/** Reads a positive integer setting, falling back when unset or invalid. */
export function intFromEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * How many reverse proxies sit in front of the API (Express "trust proxy").
 * 1 is nginx in production. 0 is a direct connection, where X-Forwarded-For
 * must not be believed. Anything that is not a whole number >= 0 means 1.
 */
export function trustProxyHops(): number {
  const raw = process.env.TRUST_PROXY_HOPS;
  if (raw === undefined || raw.trim() === '') return 1;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : 1;
}
