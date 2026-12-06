import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { DomainEventsService } from './domain-events.service.js';
import { CatalogVersionService } from './catalog-version.service.js';
import { StorefrontRevalidateClient } from './storefront-revalidate.client.js';
import { StreamTicketService } from './stream-ticket.service.js';
import { CatalogStreamController } from './catalog-stream.controller.js';
import { AdminStreamController } from './admin-stream.controller.js';
import { StreamMetricsController } from './stream-metrics.controller.js';
import { SseConnectionRegistryService } from './sse-connection-registry.service.js';

@Global()
@Module({
  imports: [
    CatalogueModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('auth.accessSecret'),
        signOptions: { expiresIn: config.get<number>('auth.accessTtl') },
      }),
    }),
  ],
  controllers: [CatalogStreamController, AdminStreamController, StreamMetricsController],
  providers: [
    CatalogVersionService,
    StorefrontRevalidateClient,
    StreamTicketService,
    DomainEventsService,
    SseConnectionRegistryService,
  ],
  exports: [DomainEventsService, CatalogVersionService, StorefrontRevalidateClient],
})
export class RealtimeModule {}
