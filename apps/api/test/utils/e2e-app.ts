import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';

/**
 * Builds the real application, configured exactly like main.ts (same
 * middleware, pipes, filters, prefix). Per-IP throttling is off unless a test
 * asks for it, so tests that make many requests are not rate limited.
 */
export async function createE2eApp(opts: { throttle?: boolean } = {}) {
  process.env.JWT_SECRET =
    process.env.JWT_SECRET ?? 'test-secret-that-is-long-enough-for-hs256';
  process.env.DISABLE_THROTTLE = opts.throttle ? '0' : '1';

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return app;
}
