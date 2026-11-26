import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { DomainEventsService } from './domain-events.service.js';
import { SseConnectionRegistryService } from './sse-connection-registry.service.js';

/** Harness / soak metrics (FIN-0004) — counts only, no secrets. */
@ApiTags('stream')
@Controller('stream')
export class StreamMetricsController {
  constructor(
    private readonly registry: SseConnectionRegistryService,
    private readonly events: DomainEventsService,
  ) {}

  @Public()
  @SkipThrottle()
  @Get('metrics')
  @ApiOperation({ summary: 'SSE connection + listener metrics (QA soak)' })
  metrics() {
    const mem = process.memoryUsage();
    return {
      connections: this.registry.snapshotAll(),
      eventListeners: this.events.listenerCount(),
      memory: {
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        external: mem.external,
      },
    };
  }
}