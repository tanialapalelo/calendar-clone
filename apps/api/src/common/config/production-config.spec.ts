import { productionConfigProblems } from './production-config';

const good = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://u:p@db:5432/app',
  JWT_SECRET: 'x'.repeat(40),
  WEB_ORIGIN: 'https://calendar.example.com',
  FRONTEND_URL: 'https://calendar.example.com',
};

describe('productionConfigProblems', () => {
  it('accepts a complete production environment', () => {
    expect(productionConfigProblems(good)).toEqual([]);
  });

  it('does not check anything outside production', () => {
    expect(productionConfigProblems({ NODE_ENV: 'development' })).toEqual([]);
  });

  it('rejects a short or missing JWT secret', () => {
    expect(productionConfigProblems({ ...good, JWT_SECRET: 'short' })).toEqual([
      expect.stringContaining('JWT_SECRET'),
    ]);
    expect(
      productionConfigProblems({ ...good, JWT_SECRET: undefined }),
    ).toEqual([expect.stringContaining('JWT_SECRET')]);
  });

  it('rejects placeholder secrets', () => {
    expect(
      productionConfigProblems({
        ...good,
        JWT_SECRET: 'replace-with-a-long-random-string-xxxxxxxxxx',
      }),
    ).toEqual([expect.stringContaining('JWT_SECRET')]);
  });

  it('rejects the placeholder value shipped in the example env file', () => {
    expect(
      productionConfigProblems({
        ...good,
        JWT_SECRET: 'CHANGE_ME_generate_with_openssl_rand_hex_32',
      }),
    ).toEqual([expect.stringContaining('JWT_SECRET')]);
  });

  it('requires https for the public origins', () => {
    const problems = productionConfigProblems({
      ...good,
      WEB_ORIGIN: 'http://calendar.example.com',
      FRONTEND_URL: 'http://calendar.example.com',
    });
    expect(problems).toHaveLength(2);
  });

  it('requires a database url', () => {
    expect(
      productionConfigProblems({ ...good, DATABASE_URL: undefined }),
    ).toEqual([expect.stringContaining('DATABASE_URL')]);
  });
});
