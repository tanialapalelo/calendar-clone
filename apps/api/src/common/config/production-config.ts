/**
 * Checks the environment a production process starts with and returns a list
 * of human-readable problems (empty when everything is fine). Pure, so it can
 * be tested without touching process.env. main.ts refuses to boot on problems.
 *
 * Values are never echoed in the messages: only variable names.
 */
type Env = Record<string, string | undefined>;

const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER = /replace|changeme|change-me|example|your-|secret-for/i;

export function productionConfigProblems(env: Env): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const problems: string[] = [];

  if (!env.DATABASE_URL) problems.push('DATABASE_URL is not set');

  const secret = env.JWT_SECRET ?? '';
  if (secret.length < MIN_SECRET_LENGTH || PLACEHOLDER.test(secret)) {
    problems.push(
      `JWT_SECRET must be a real random value of at least ${MIN_SECRET_LENGTH} characters`,
    );
  }

  for (const name of ['WEB_ORIGIN', 'FRONTEND_URL'] as const) {
    const value = env[name] ?? '';
    // WEB_ORIGIN may list several origins separated by commas.
    const parts = value.split(',').map((p) => p.trim());
    if (!value || parts.some((p) => !p.startsWith('https://'))) {
      problems.push(`${name} must be set and use https://`);
    }
  }

  return problems;
}
