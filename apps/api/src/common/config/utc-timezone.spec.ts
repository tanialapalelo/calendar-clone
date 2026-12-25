import { execFileSync } from 'node:child_process';
import path from 'node:path';

/**
 * Recurrence expansion reads wall-clock fields with local-time getters, which
 * is only correct when the process runs in UTC. Run in a child process because
 * Jest's sandbox does not let a test change the process timezone.
 */
describe('utc-timezone', () => {
  const probe = (withPin: boolean) =>
    execFileSync(
      process.execPath,
      [
        '-e',
        `${withPin ? "require('ts-node/register/transpile-only'); require('./src/common/config/utc-timezone');" : ''}
         // 02:30 on the US spring-forward day exists in UTC but not in New York.
         console.log(new Date(2027, 2, 14, 2, 30).getTimezoneOffset());`,
      ],
      {
        cwd: path.join(__dirname, '../../..'),
        env: { ...process.env, TZ: 'America/New_York' },
      },
    )
      .toString()
      .trim();

  it('is needed: without it a New York host has a non-zero offset', () => {
    expect(probe(false)).not.toBe('0');
  });

  it('pins the process to UTC even when the host is configured otherwise', () => {
    expect(probe(true)).toBe('0');
  });
});
