import { Global, Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { DomainEventsService } from './domain-events.service.js';
import { CatalogVersionService } from './catalog-version.service.js';
import { StorefrontRevalidateClient } from './storefront-revalidate.client.js';
import { StreamTicketService } from './stream-ticket.service.js';
import { CatalogStreamController } from './catalog-stream.controller.js';
import { AdminStreamController } from './admin-stream.controller.js';

@Global()
@Module({
  imports: [CatalogueModule],
  controllers: [CatalogStreamController, AdminStreamController],
  providers: [
    CatalogVersionService,
    StorefrontRevalidateClient,
    StreamTicketService,
    DomainEventsService,
  ],
  exports: [DomainEventsService, CatalogVersionService, StorefrontRevalidateClient],
})
export class RealtimeModule {}
