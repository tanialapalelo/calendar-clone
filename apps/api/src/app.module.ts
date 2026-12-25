import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { CalendarsModule } from './calendars/calendars.module';
import { EventsModule } from './events/events.module';
import { MailerModule } from './mailer/mailer.module';
import { RemindersModule } from './reminders/reminders.module';
import { BookingModule } from './booking/booking.module';
import { SettingsModule } from './settings/settings.module';
import { DemoModule } from './demo/demo.module';
import { HealthModule } from './health/health.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { pinoHttpOptions } from './common/logging/pino-options';

@Module({
  imports: [
    // Structured JSON logging (see pino-options.ts for what is, and is not, logged).
    LoggerModule.forRoot({ pinoHttp: pinoHttpOptions() }),
    // Per-IP limit for every route: 120 a minute. Sensitive routes lower it
    // with @Throttle (sign-in, demo, invitations, account deletion). The
    // client address is req.ip, which configureApp resolves from the one
    // trusted proxy hop. DISABLE_THROTTLE=1 exists for the test suite only.
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 120 }],
      skipIf: () => process.env.DISABLE_THROTTLE === '1',
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    RateLimitModule,
    SchedulerModule,
    AuthModule,
    CalendarsModule,
    EventsModule,
    MailerModule,
    RemindersModule,
    BookingModule,
    SettingsModule,
    DemoModule,
    HealthModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // RequestIdMiddleware must run before Pino so genReqId can read req.id
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
