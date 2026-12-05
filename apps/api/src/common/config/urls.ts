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
