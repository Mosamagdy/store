import { Global, Module } from '@nestjs/common';
import { AppConfigModule } from '../../config/config.module.js';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

/**
 * QA R3-0002: RedisThrottlerStorage must be visible to ThrottlerModule.forRootAsync.
 * Providing it only on AppModule left the async factory unable to inject it.
 */
@Global()
@Module({
  imports: [AppConfigModule],
  providers: [RedisThrottlerStorage],
  exports: [RedisThrottlerStorage],
})
export class ThrottlingModule {}
