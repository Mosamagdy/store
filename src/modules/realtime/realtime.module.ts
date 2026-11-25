import { Global, Module } from '@nestjs/common';
import { DomainEventsService } from './domain-events.service.js';

@Global()
@Module({
  providers: [DomainEventsService],
  exports: [DomainEventsService],
})
export class RealtimeModule {}
