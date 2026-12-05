import { Global, Module } from '@nestjs/common';
import { GlobalLimiter } from './global-limiter.service';

@Global()
@Module({
  providers: [
    { provide: GlobalLimiter, useFactory: () => new GlobalLimiter() },
  ],
  exports: [GlobalLimiter],
})
export class RateLimitModule {}
