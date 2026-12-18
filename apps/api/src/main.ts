// Sentry MUST be the first import so it can instrument Node internals.
import './instrument';
import './common/config/utc-timezone';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import { productionConfigProblems } from './common/config/production-config';

async function bootstrap() {
  // Refuse to start production with a weak or missing setting, rather than
  // run and fail on the first request. Only variable names are printed.
  const problems = productionConfigProblems(process.env);
  if (problems.length > 0) {
    for (const p of problems) console.error(`config error: ${p}`);
    process.exit(1);
  }

  // Disable NestJS default logger during bootstrap so we don't get duplicate output.
  // The Pino logger (registered in AppModule) replaces it after the app is created.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  configureApp(app);

  app.enableShutdownHooks();

  // The container publishes this port on loopback only. Listening on all
  // interfaces inside the container is what lets Docker reach it.
  await app.listen(process.env.PORT ?? 3001, process.env.HOST ?? '0.0.0.0');
}

bootstrap().catch((err: unknown) => {
  console.error(err instanceof Error ? err.name : 'startup failed');
  process.exit(1);
});
